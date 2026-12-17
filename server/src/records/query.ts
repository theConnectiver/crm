import { HttpError } from "../errors.ts";
import { columnOf, type Column, type Entity } from "./entities.ts";

export type SqlValue = string | number | null;

export type ListQuery = {
  where: string;
  params: SqlValue[];
  orderBy: string;
  limit: number;
  offset: number;
};

export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 1000;
const MAX_IN_VALUES = 100;
const MAX_SORT_KEYS = 5;

/** Operator name -> SQL comparison. The only operator text that reaches SQL. */
const COMPARISONS: Record<string, string> = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
};
const TEXT_ONLY_OPS = new Set(["like", "ilike"]);
const OPERATORS = new Set([
  ...Object.keys(COMPARISONS),
  ...TEXT_ONLY_OPS,
  "in",
  "nin",
  "is",
  "cs",
]);
const MAX_CONTAINS_VALUES = 20;

/**
 * Explicit allow-list of the JSON list columns that take `cs`, per entity table
 * (the screens use `tags@cs` on contacts and `contact_ids@cs` on deals).
 * Any other JSON column would become a search oracle on its values.
 */
const CONTAINS_COLUMNS: Record<string, readonly string[]> = {
  contact_refs: ["tags"],
  contacts_summary: ["tags"],
  deals: ["contact_ids"],
};

const RESERVED = new Set(["order", "limit", "offset", "q"]);
const MAX_SEARCH_WORDS = 8;

const show = (value: string): string => JSON.stringify(value.slice(0, 64));

/** Quote an identifier that already passed the whitelist. */
const quote = (name: string): string => `"${name}"`;

function typedValue(column: Column, raw: string, field: string): SqlValue {
  if (column.kind === "integer") {
    const n = Number(raw);
    if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(n)) {
      throw new HttpError(400, `Filter on ${field} needs an integer value`);
    }
    return n;
  }
  return raw;
}

function parseKey(key: string): { field: string; op: string } {
  const at = key.indexOf("@");
  return at === -1
    ? { field: key, op: "eq" }
    : { field: key.slice(0, at), op: key.slice(at + 1) };
}

/**
 * `cs`: the JSON list holds every listed value (`{1,2}` or `[1,2]`, the
 * PostgREST array literal). One bound parameter per value; a column that is
 * null or not valid JSON counts as an empty list.
 */
function containsFilter(
  col: string,
  raw: string,
): { sql: string; params: SqlValue[] } {
  const wrapped =
    (raw.startsWith("{") && raw.endsWith("}")) ||
    (raw.startsWith("[") && raw.endsWith("]"));
  const inner = wrapped ? raw.slice(1, -1) : raw;
  const items = inner.split(",").map((item) => item.trim());
  if (
    inner.trim() === "" ||
    items.length > MAX_CONTAINS_VALUES ||
    items.some((item) => item === "")
  ) {
    throw new HttpError(
      400,
      `Operator cs takes 1 to ${MAX_CONTAINS_VALUES} values`,
    );
  }
  const list = `json_each(case when json_valid(${col}) then ${col} else '[]' end)`;
  return {
    sql: items
      .map(() => `exists (select 1 from ${list} where value = ?)`)
      .join(" and "),
    params: items.map((item) => (/^-?\d+$/.test(item) ? Number(item) : item)),
  };
}

function buildFilter(
  entity: Entity,
  key: string,
  raw: string,
): { sql: string; params: SqlValue[] } {
  const { field, op } = parseKey(key);
  const column = columnOf(entity, field);
  if (!column) throw new HttpError(400, `Unknown field ${show(field)}`);
  if (!OPERATORS.has(op))
    throw new HttpError(400, `Unknown operator ${show(op)}`);
  // `cs` (contains) is the only operator a JSON list column takes.
  if (column.kind === "json" && op !== "cs") {
    throw new HttpError(400, `Field ${field} cannot be filtered`);
  }
  const col = quote(field);

  if (op === "cs") {
    if (
      column.kind !== "json" ||
      !CONTAINS_COLUMNS[entity.table]?.includes(field)
    ) {
      throw new HttpError(400, `Operator cs is not allowed on ${show(field)}`);
    }
    return containsFilter(col, raw);
  }

  if (op === "is") {
    if (raw === "null") return { sql: `${col} is null`, params: [] };
    if (raw === "notnull") return { sql: `${col} is not null`, params: [] };
    throw new HttpError(400, `Operator is takes null or notnull`);
  }
  if (op === "in" || op === "nin") {
    const inner =
      raw.startsWith("(") && raw.endsWith(")") ? raw.slice(1, -1) : raw;
    const items = inner.split(",");
    if (inner === "" || items.length > MAX_IN_VALUES) {
      throw new HttpError(
        400,
        `Operator ${op} takes 1 to ${MAX_IN_VALUES} values`,
      );
    }
    return {
      sql: `${col} ${op === "in" ? "in" : "not in"} (${items.map(() => "?").join(", ")})`,
      params: items.map((item) => typedValue(column, item, field)),
    };
  }
  if (TEXT_ONLY_OPS.has(op)) {
    if (column.kind !== "text") {
      throw new HttpError(400, `Operator ${op} needs a text field`);
    }
    // PostgREST semantics: the client supplies the wildcards (% and _), and
    // `*` is accepted as an alias of `%` (what ra-data-postgrest sends).
    const pattern = raw.replaceAll("*", "%");
    return op === "like"
      ? { sql: `${col} like ?`, params: [pattern] }
      : { sql: `lower(${col}) like lower(?)`, params: [pattern] };
  }
  return {
    sql: `${col} ${COMPARISONS[op]!} ?`,
    params: [typedValue(column, raw, field)],
  };
}

/** `q`: every word must appear in at least one of the entity's search columns. */
function buildSearch(
  entity: Entity,
  raw: string,
): { sql: string; params: SqlValue[] } | undefined {
  const words = raw.split(/\s+/).filter((word) => word !== "");
  if (words.length === 0) return undefined;
  if (!entity.search)
    throw new HttpError(400, "This entity cannot be searched");
  if (words.length > MAX_SEARCH_WORDS) {
    throw new HttpError(400, `q takes at most ${MAX_SEARCH_WORDS} words`);
  }
  const params: SqlValue[] = [];
  const groups = words.map((word) => {
    const pattern = `%${word.replace(/[\\%_]/g, "\\$&")}%`;
    params.push(...entity.search!.map(() => pattern));
    return `(${entity.search!.map((c) => `${quote(c)} like ? escape '\\'`).join(" or ")})`;
  });
  return { sql: groups.join(" and "), params };
}

function parseOrder(entity: Entity, raw: string | undefined): string {
  const parts: string[] = [];
  const used = new Set<string>();
  const specs = raw === undefined || raw === "" ? [] : raw.split(",");
  if (specs.length > MAX_SORT_KEYS) {
    throw new HttpError(400, `At most ${MAX_SORT_KEYS} sort keys`);
  }
  for (const spec of specs) {
    const [field = "", dir = "asc", ...rest] = spec.split(".");
    const column = columnOf(entity, field);
    if (!column || column.kind === "json" || rest.length > 0) {
      throw new HttpError(400, `Cannot sort by ${show(spec)}`);
    }
    if (dir !== "asc" && dir !== "desc") {
      throw new HttpError(400, `Sort direction must be asc or desc`);
    }
    if (used.has(field)) continue;
    used.add(field);
    parts.push(`${quote(field)} ${dir}`);
  }
  // A stable tie-breaker keeps pages consistent.
  if (!used.has("id")) parts.push(`"id" asc`);
  return parts.join(", ");
}

function parseInteger(
  raw: string | undefined,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < min || n > max) {
    throw new HttpError(
      400,
      `${name} must be an integer from ${min} to ${max}`,
    );
  }
  return n;
}

/**
 * Turn the query string into SQL fragments. Fields and operators are looked up
 * in whitelists; values are always returned as bound parameters.
 */
export function buildListQuery(
  entity: Entity,
  query: Readonly<Record<string, string>>,
): ListQuery {
  const clauses: string[] = [];
  const params: SqlValue[] = [];
  for (const [key, raw] of Object.entries(query)) {
    if (RESERVED.has(key)) continue;
    const filter = buildFilter(entity, key, raw);
    clauses.push(filter.sql);
    params.push(...filter.params);
  }
  const search = buildSearch(entity, query["q"] ?? "");
  if (search) {
    clauses.push(search.sql);
    params.push(...search.params);
  }
  return {
    where: clauses.length > 0 ? `where ${clauses.join(" and ")}` : "",
    params,
    orderBy: parseOrder(entity, query["order"]),
    limit: parseInteger(query["limit"], "limit", DEFAULT_LIMIT, 1, MAX_LIMIT),
    offset: parseInteger(
      query["offset"],
      "offset",
      0,
      0,
      Number.MAX_SAFE_INTEGER,
    ),
  };
}
