// See adr/ADR-020-mcp-server-from-openapi.md
import { ENTITIES, type Entity } from "../records/entities.ts";
import {
  ACTION_SEGMENTS,
  DESCRIPTIONS,
  DESTRUCTIVE_EXTRA,
  FILTER_SYNTAX,
  NAME_OVERRIDES,
  OPEN_WORLD,
  READ_ONLY_POSTS,
  exclusionReason,
} from "./descriptions.ts";

type Json = Record<string, unknown>;

export type ToolAnnotations = {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
};

/** One MCP tool backed by one route (a record entity yields one tool per entity). */
export type ApiTool = {
  name: string;
  description: string;
  inputSchema: Json;
  annotations: ToolAnnotations;
  /** HTTP method and path with {param} placeholders. */
  method: string;
  path: string;
  /** Operation key ("METHOD /path") the parity test matches against routes. */
  operation: string;
  /** Path parameters (fixed ones, such as the entity, are pre-filled). */
  pathParams: string[];
  queryParams: string[];
  hasBody: boolean;
  /** Fixed path parameter values, such as {entity: "contacts"}. */
  fixed: Record<string, string>;
  /** List tools take a `filters` map merged into the query. */
  acceptsFilters: boolean;
};

type Parameter = {
  name: string;
  in: "path" | "query" | "header" | "cookie";
  required?: boolean;
  description?: string;
  schema?: Json;
};
type Operation = {
  summary?: string;
  description?: string;
  parameters?: Parameter[];
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: Json }>;
  };
  responses?: Record<string, { content?: Record<string, unknown> }>;
};
type Doc = {
  paths: Record<string, Record<string, Operation>>;
  components?: { schemas?: Record<string, Json> };
};

const METHODS = ["get", "post", "put", "patch", "delete"];

/** Fastify spelling (:id) to OpenAPI spelling ({id}). */
export const toOpenApiPath = (url: string): string =>
  url.replace(/:([A-Za-z0-9_]+)/g, "{$1}");

export const operationKey = (method: string, url: string): string =>
  `${method.toUpperCase()} ${toOpenApiPath(url)}`;

/** Replace $ref by the schema it names, so a tool schema stands alone. */
function inline(schema: unknown, doc: Doc, depth = 0): unknown {
  if (depth > 8 || schema === null || typeof schema !== "object") return schema;
  if (Array.isArray(schema))
    return schema.map((s) => inline(s, doc, depth + 1));
  const obj = schema as Json;
  const ref = obj["$ref"];
  if (typeof ref === "string") {
    const target = doc.components?.schemas?.[ref.split("/").pop() ?? ""];
    return target ? inline(target, doc, depth + 1) : {};
  }
  const out: Json = {};
  for (const [k, v] of Object.entries(obj)) out[k] = inline(v, doc, depth + 1);
  return out;
}

function deriveName(method: string, path: string): string {
  const override = NAME_OVERRIDES.get(`${method} ${path}`);
  if (override) return override;
  const segments = path.split("/").filter(Boolean);
  const words: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    if (s === "api" && i === 0) continue;
    if (s.startsWith("{")) continue;
    // "accounts/{accountId}/x" is only a scope: the resource is x.
    if (s === "accounts" && segments[i + 1] === "{accountId}") continue;
    words.push(s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  }
  const last = segments.at(-1)!;
  const endsOnParam = last.startsWith("{");
  const lastWord = words.at(-1) ?? "";
  let verb: string;
  if (method === "GET") verb = endsOnParam ? "get" : "list";
  else if (method === "POST")
    verb = ACTION_SEGMENTS.has(lastWord) ? "" : "create";
  else if (method === "DELETE") verb = "delete";
  else if (method === "PUT" && endsOnParam) verb = "replace";
  else verb = "update";
  // A singleton read ("/auth/session", "/api/push/prefs") is a get, not a list.
  return [...words, verb].filter(Boolean).join("_");
}

const isAdminWrite = (method: string, path: string) =>
  path.startsWith("/api/admin/") && method !== "GET";

function annotate(method: string, path: string, name: string): ToolAnnotations {
  const key = `${method} ${path}`;
  const readOnly = method === "GET" || READ_ONLY_POSTS.has(key);
  const destructive =
    !readOnly &&
    (method === "DELETE" ||
      isAdminWrite(method, path) ||
      DESTRUCTIVE_EXTRA.has(key));
  return {
    title: name.replace(/_/g, " "),
    readOnlyHint: readOnly,
    destructiveHint: destructive,
    idempotentHint:
      readOnly || method === "PUT" || method === "PATCH" || method === "DELETE",
    openWorldHint: OPEN_WORLD.has(key),
  };
}

function describe(
  op: Operation,
  name: string,
  key: string,
  annotations: ToolAnnotations,
  method: string,
  path: string,
): string {
  const parts: string[] = [];
  const base = DESCRIPTIONS[name] ?? op.summary ?? `${method} ${path}`;
  parts.push(base.endsWith(".") ? base : `${base}.`);
  if (!DESCRIPTIONS[name] && op.description) parts.push(op.description);
  if (annotations.destructiveHint) {
    parts.push(
      "DESTRUCTIVE: changes or removes data, or reaches people outside the CRM, and may not be undoable. Confirm with the user unless they already asked for exactly this.",
    );
  } else if (annotations.readOnlyHint) {
    parts.push("Read-only.");
  } else {
    parts.push("Writes data.");
  }
  parts.push(
    `Calls ${method} ${path} with the caller's own credentials and rights.`,
  );
  void key;
  return parts.join(" ");
}

function columnHelp(name: string, entity: Entity): string {
  const writable = Object.entries(entity.columns)
    .filter(([, c]) => !c.readOnly)
    .filter(
      ([col]) =>
        !entity.readOnly ||
        entity.writableColumns?.includes(col) ||
        isContactWrite(name, col),
    )
    .map(([col, c]) => `${col} (${c.kind}${c.required ? ", required" : ""})`);
  return writable.join(", ");
}

/** Contacts keep Stalwart-owned columns writable through the write-through. */
const isContactWrite = (name: string, column: string) =>
  name === "contacts" &&
  !["id", "stalwart_id", "address_book_id", "state", "synced_at"].includes(
    column,
  );

function schemaOf(properties: Json, required: string[]): Json {
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}

function build(
  doc: Doc,
  path: string,
  method: string,
  op: Operation,
  fixed: Record<string, string>,
  nameOverride?: string,
): ApiTool {
  const key = `${method.toUpperCase()} ${path}`;
  const concretePath = path;
  const name = nameOverride ?? deriveName(method.toUpperCase(), path);
  const properties: Json = {};
  const required: string[] = [];
  const pathParams: string[] = [];
  const queryParams: string[] = [];
  for (const p of op.parameters ?? []) {
    if (p.in !== "path" && p.in !== "query") continue;
    if (p.in === "path" && p.name in fixed) continue;
    const schema = (inline(p.schema ?? {}, doc) as Json) ?? {};
    properties[p.name] = p.description
      ? { ...schema, description: p.description }
      : schema;
    if (p.required || p.in === "path") required.push(p.name);
    (p.in === "path" ? pathParams : queryParams).push(p.name);
  }
  const bodySchema = op.requestBody?.content?.["application/json"]?.schema;
  const hasBody = bodySchema !== undefined;
  if (hasBody) {
    properties["body"] = {
      ...(inline(bodySchema, doc) as Json),
      description: "JSON request body.",
    };
    if (op.requestBody?.required !== false) required.push("body");
  }
  const annotations = annotate(method.toUpperCase(), path, name);
  return {
    name,
    description: describe(
      op,
      name,
      key,
      annotations,
      method.toUpperCase(),
      concretePath,
    ),
    inputSchema: schemaOf(properties, required),
    annotations,
    method: method.toUpperCase(),
    path,
    operation: key,
    pathParams,
    queryParams,
    hasBody,
    fixed,
    acceptsFilters: false,
  };
}

const isWritable = (e: Entity) =>
  !e.readOnly || e.writableColumns !== undefined;

/** The optional dry-run argument of the record write tools (see records/dryRun.ts). */
const DRY_RUN_ARG = {
  type: "boolean",
  description:
    "Dry run: run the same validation and permission checks and return the preview of the change (before/after) without committing anything: no write, no audit entry, no approval request, no mail. Default false.",
};

const DRY_RUN_TEXT =
  "Accepts dryRun: true to preview the change (before/after) without committing it.";

/** Record tools of one entity: list, get and (when writable) create, update, delete. */
function entityTools(doc: Doc, entityName: string): ApiTool[] {
  const entity = (ENTITIES as Record<string, Entity>)[entityName];
  if (!entity) return [];
  const fixed = { entity: entityName };
  const out: ApiTool[] = [];
  const cols = columnHelp(entityName, entity);
  const all = Object.keys(entity.columns).join(", ");
  const make = (method: string, path: string, verb: string, text: string) => {
    const op = doc.paths[path]?.[method.toLowerCase()];
    if (!op) return;
    const tool = build(doc, path, method, op, fixed, `${entityName}_${verb}`);
    tool.description = `${text} Calls ${method} ${path} with the caller's own credentials and rights.`;
    out.push(tool);
    return tool;
  };
  const list = make(
    "GET",
    "/api/{entity}",
    "list",
    `List ${entityName} records. Columns: ${all}. ${FILTER_SYNTAX} Read-only.`,
  );
  if (list) {
    list.acceptsFilters = true;
    (list.inputSchema["properties"] as Json)["filters"] = {
      type: "object",
      additionalProperties: { type: "string" },
      description:
        'Column filters as {"field@operator": "value"}, e.g. {"status@eq":"hot"}. See the tool description for operators.',
    };
  }
  make(
    "GET",
    "/api/{entity}/{id}",
    "get",
    `Read one ${entityName} record by id. Read-only.`,
  );
  if (isWritable(entity)) {
    const create = make(
      "POST",
      "/api/{entity}",
      "create",
      `Create a ${entityName} record. body holds the writable columns: ${cols}. Custom fields go in custom_data (see meta_schema_get). Writes data.`,
    );
    const update = make(
      "PATCH",
      "/api/{entity}/{id}",
      "update",
      `Update some fields of a ${entityName} record: send only the columns to change in body (${cols}). Writes data.`,
    );
    const del = make(
      "DELETE",
      "/api/{entity}/{id}",
      "delete",
      `DELETE a ${entityName} record by id and return its last state. DESTRUCTIVE: children may be removed with it; confirm with the user first.`,
    );
    if (del) del.annotations.destructiveHint = true;
    for (const tool of [create, update, del]) {
      if (!tool) continue;
      (tool.inputSchema["properties"] as Json)["dryRun"] = DRY_RUN_ARG;
      tool.description = `${tool.description} ${DRY_RUN_TEXT}`;
    }
  }
  return out;
}

/** Every tool the OpenAPI document yields. Throws when two tools share a name. */
export function buildApiTools(document: Record<string, unknown>): ApiTool[] {
  const doc = document as unknown as Doc;
  const tools: ApiTool[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      // The static front ("/") is documented when STATIC_DIR is set: not an API.
      if (path === "/") continue;
      if (exclusionReason(method.toUpperCase(), path)) continue;
      if (path === "/api/{entity}" || path === "/api/{entity}/{id}") continue;
      tools.push(build(doc, path, method, op, {}));
    }
  }
  for (const entityName of Object.keys(ENTITIES))
    tools.push(...entityTools(doc, entityName));
  // Two routes can derive one name (".../{direction}" and ".../{direction}/{id}"):
  // the one with more path parameters gets "_by_<its last parameter>".
  const groups = new Map<string, ApiTool[]>();
  for (const t of tools) groups.set(t.name, [...(groups.get(t.name) ?? []), t]);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.pathParams.length - b.pathParams.length);
    for (const t of group.slice(1)) {
      const last = (t.pathParams.at(-1) ?? "id")
        .replace(/([A-Z])/g, "_$1")
        .toLowerCase();
      t.name = `${t.name}_by_${last}`;
    }
  }
  const seen = new Set<string>();
  for (const t of tools) {
    if (seen.has(t.name)) throw new Error(`MCP tool name collision: ${t.name}`);
    seen.add(t.name);
  }
  return tools;
}

/** Operation keys exposed as tools (the entity routes count once the entity tools exist). */
export function exposedOperations(tools: readonly ApiTool[]): Set<string> {
  return new Set(tools.map((t) => t.operation));
}
