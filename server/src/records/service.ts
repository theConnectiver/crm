import { z } from "zod";
import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { entityOf, type Column, type Entity } from "./entities.ts";
import { buildListQuery, type SqlValue } from "./query.ts";
import { validateCustom } from "./validateCustom.ts";

export type RecordData = Record<string, unknown>;
export type NamedEntity = Entity & { name: string };

export const quote = (name: string): string => `"${name}"`;

function selectList(entity: Entity): string {
  return Object.keys(entity.columns).map(quote).join(", ");
}

function decode(entity: Entity, row: Record<string, unknown>): RecordData {
  const out: RecordData = {};
  for (const [name, column] of Object.entries(entity.columns)) {
    const value = row[name];
    out[name] =
      column.kind === "json" && typeof value === "string"
        ? (JSON.parse(value) as unknown)
        : value;
  }
  return out;
}

function fieldSchema(column: Column): z.ZodType {
  switch (column.kind) {
    case "integer":
      return z.number().int().safe();
    case "text":
      return z.string();
    case "json":
      return z.json();
  }
}

/** Zod schema of a request body: writable columns only, unknown keys refused. */
function bodySchema(entity: Entity, partial: boolean): z.ZodType<RecordData> {
  const shape: Record<string, z.ZodType> = {};
  for (const [name, column] of Object.entries(entity.columns)) {
    if (column.readOnly) continue;
    if (entity.readOnly && !entity.writableColumns?.includes(name)) continue;
    // custom_data is an object of user-defined fields; S2 validates its keys.
    const base =
      name === "custom_data"
        ? z.record(z.string(), z.json())
        : column.required
          ? fieldSchema(column)
          : fieldSchema(column).nullable();
    shape[name] = partial || !column.required ? base.optional() : base;
  }
  return z.strictObject(shape) as unknown as z.ZodType<RecordData>;
}

export function parseBody(
  entity: Entity,
  partial: boolean,
  body: unknown,
): RecordData {
  const result = bodySchema(entity, partial).safeParse(body);
  if (!result.success) {
    // Paths and codes only: never echo submitted values.
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    throw new HttpError(400, message);
  }
  return result.data;
}

export function encode(entity: Entity, name: string, value: unknown): SqlValue {
  const column = entity.columns[name] as Column;
  if (value === null) return null;
  return column.kind === "json" ? JSON.stringify(value) : (value as SqlValue);
}

/** Map a SQLite constraint failure to a client error without leaking SQL. */
export function translate(error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT")) {
    if (
      code === "SQLITE_CONSTRAINT_NOTNULL" ||
      code === "SQLITE_CONSTRAINT_CHECK"
    ) {
      throw new HttpError(400, "A value violates a constraint");
    }
    throw new HttpError(409, "The change conflicts with existing data");
  }
  throw error;
}

export function fetchRow(
  db: Db,
  entity: Entity,
  id: number,
): RecordData | undefined {
  const row = db
    .prepare(
      `select ${selectList(entity)} from ${quote(entity.table)} where "id" = ?`,
    )
    .get(id) as Record<string, unknown> | undefined;
  return row ? decode(entity, row) : undefined;
}

function requireWritable(entity: NamedEntity, updateBody?: unknown): void {
  if (!entity.readOnly) return;
  // A read-only entity still takes an update that touches only its CRM-only columns.
  if (
    typeof updateBody === "object" &&
    updateBody !== null &&
    entity.writableColumns !== undefined
  ) {
    const keys = Object.keys(updateBody);
    const writable = entity.writableColumns;
    if (keys.length > 0 && keys.every((k) => writable.includes(k))) return;
  }
  throw new HttpError(405, `${entity.name} is read-only in this API`);
}

/**
 * An owner is a CRM user: a made-up id is a client error, not a constraint
 * failure. An explicit `owner_id: null` is accepted on purpose (PRD D4: a
 * record has an owner and/or an organization); only an omitted owner on
 * create defaults to the current user.
 */
export function requireKnownOwner(db: Db, data: RecordData): void {
  const owner = data["owner_id"];
  if (typeof owner !== "number") return;
  if (!db.prepare("select 1 from users where id = ?").get(owner)) {
    throw new HttpError(400, "owner_id: no such user");
  }
}

/** Same rule for the organization: an unknown id is a 400, not a 409. */
export function requireKnownOrganization(db: Db, data: RecordData): void {
  const organization = data["organization_id"];
  if (typeof organization !== "number") return;
  if (
    !db.prepare("select 1 from organizations where id = ?").get(organization)
  ) {
    throw new HttpError(400, "organization_id: no such organization");
  }
}

export function listRecords(
  db: Db,
  entityName: string,
  query: Readonly<Record<string, string>>,
  /** Role scope (CRM-7): only rows owned by these users. Null or omitted: every row. */
  ownerIds: readonly number[] | null = null,
  /** Owners whose e-mail the caller may read (users read scope). Null or omitted: all. */
  emailOwners: readonly number[] | null = null,
): { rows: RecordData[]; total: number; offset: number } {
  const entity = entityOf(entityName);
  const q = buildListQuery(entity, query);
  const ownerColumn = entity.ownerColumn ?? "owner_id";
  if (ownerIds !== null && ownerColumn in entity.columns) {
    const clause = `"${ownerColumn}" in (${ownerIds.map(() => "?").join(", ") || "null"})`;
    q.where = q.where ? `${q.where} and ${clause}` : `where ${clause}`;
    q.params.push(...ownerIds);
  }
  const table = quote(entity.table);
  const rows = db
    .prepare(
      `select ${selectList(entity)} from ${table} ${q.where} order by ${q.orderBy} limit ? offset ?`,
    )
    .all(...q.params, q.limit, q.offset) as Record<string, unknown>[];
  const { total } = db
    .prepare(`select count(*) as total from ${table} ${q.where}`)
    .get(...q.params) as { total: number };
  return {
    rows: rows.map((row) => hideOwnerEmail(decode(entity, row), emailOwners)),
    total,
    offset: q.offset,
  };
}

/**
 * One record. With a role scope (CRM-7), a row owned by someone outside the
 * scope answers 404, like a missing one: its existence is not revealed.
 */
export function getRecord(
  db: Db,
  entityName: string,
  id: number,
  ownerIds: readonly number[] | null = null,
  emailOwners: readonly number[] | null = null,
): RecordData {
  const entity = entityOf(entityName);
  const record = fetchRow(db, entity, id);
  if (!record || !ownerInScope(record, ownerIds, entity.ownerColumn)) {
    throw new HttpError(404, "Record not found");
  }
  return hideOwnerEmail(record, emailOwners);
}

/** `owner_email` is a users read: null unless the caller's users scope covers that owner. */
export function hideOwnerEmail(
  record: RecordData,
  emailOwners: readonly number[] | null,
): RecordData {
  if (emailOwners === null || !("owner_email" in record)) return record;
  const owner = record["owner_id"];
  return typeof owner === "number" && emailOwners.includes(owner)
    ? record
    : { ...record, owner_email: null };
}

/** Whether a record's owner is inside the role scope (always, when no scope applies). */
export function ownerInScope(
  record: RecordData,
  ownerIds: readonly number[] | null,
  column = "owner_id",
): boolean {
  if (ownerIds === null || !(column in record)) return true;
  const owner = record[column];
  return typeof owner === "number" && ownerIds.includes(owner);
}

export function createRecord(
  db: Db,
  entityName: string,
  body: unknown,
  actor: string | null,
  /** CRM user who creates the record: the owner unless the body names another valid user. */
  currentUserId: number | null = null,
): RecordData {
  const entity = entityOf(entityName);
  requireWritable(entity);
  const data = parseBody(entity, false, body);
  if ("owner_id" in entity.columns && data["owner_id"] === undefined) {
    if (currentUserId !== null) data["owner_id"] = currentUserId;
  }
  requireKnownOwner(db, data);
  requireKnownOrganization(db, data);
  if ("custom_data" in entity.columns) {
    validateCustom(db, entity.name, (data["custom_data"] ?? {}) as RecordData);
  }
  const names = Object.keys(data);
  const sql =
    names.length === 0
      ? `insert into ${quote(entity.table)} default values`
      : `insert into ${quote(entity.table)} (${names.map(quote).join(", ")}) values (${names.map(() => "?").join(", ")})`;
  try {
    return db.transaction(() => {
      const info = db
        .prepare(sql)
        .run(...names.map((n) => encode(entity, n, data[n])));
      const id = Number(info.lastInsertRowid);
      const record = fetchRow(db, entity, id) as RecordData;
      writeAudit(db, {
        actor,
        action: "create",
        entity: entity.name,
        recordId: id,
        after: record,
      });
      return record;
    })();
  } catch (error) {
    return translate(error);
  }
}

export function updateRecord(
  db: Db,
  entityName: string,
  id: number,
  body: unknown,
  actor: string | null,
): RecordData {
  const entity = entityOf(entityName);
  requireWritable(entity, body ?? {});
  const data = parseBody(entity, true, body);
  requireKnownOwner(db, data);
  requireKnownOrganization(db, data);
  if (data["custom_data"] !== undefined) {
    validateCustom(db, entity.name, data["custom_data"] as RecordData);
  }
  const names = Object.keys(data);
  if (names.length === 0) throw new HttpError(400, "No field to update");
  const assignments = names.map((n) => `${quote(n)} = ?`);
  const values = names.map((n) => encode(entity, n, data[n]));
  if (entity.touch) {
    assignments.push(
      `${quote(entity.touch)} = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    );
  }
  try {
    return db.transaction(() => {
      const before = fetchRow(db, entity, id);
      if (!before) throw new HttpError(404, "Record not found");
      db.prepare(
        `update ${quote(entity.table)} set ${assignments.join(", ")} where "id" = ?`,
      ).run(...values, id);
      const after = fetchRow(db, entity, id) as RecordData;
      writeAudit(db, {
        actor,
        action: "update",
        entity: entity.name,
        recordId: id,
        before,
        after,
      });
      return after;
    })();
  } catch (error) {
    return translate(error);
  }
}

/** Rows a foreign key cascade will remove along with this one, depth first. */
function cascaded(
  db: Db,
  entity: NamedEntity,
  id: number,
): { entity: NamedEntity; id: number; record: RecordData }[] {
  const out: { entity: NamedEntity; id: number; record: RecordData }[] = [];
  for (const child of entity.children ?? []) {
    if (child.onDelete === "detach") continue;
    const childEntity = entityOf(child.entity);
    const ids = db
      .prepare(
        `select "id" from ${quote(childEntity.table)} where ${quote(child.column)} = ?`,
      )
      .all(id) as { id: number }[];
    for (const row of ids) {
      out.push(...cascaded(db, childEntity, row.id));
      out.push({
        entity: childEntity,
        id: row.id,
        record: fetchRow(db, childEntity, row.id) as RecordData,
      });
    }
  }
  return out;
}

/**
 * Refuse a delete whose cascade or detach would touch rows outside the
 * caller's write scope (`ownerIds`, null = unrestricted). Run before anything
 * is written: nothing is deleted when it throws.
 */
export function assertCascadeInScope(
  db: Db,
  entity: NamedEntity,
  id: number,
  ownerIds: readonly number[] | null,
): void {
  if (ownerIds === null) return;
  let foreign = 0;
  const walk = (parent: NamedEntity, parentId: number): void => {
    for (const child of parent.children ?? []) {
      const childEntity = entityOf(child.entity);
      const rows = db
        .prepare(
          `select "id" from ${quote(childEntity.table)} where ${quote(child.column)} = ?`,
        )
        .all(parentId) as { id: number }[];
      for (const row of rows) {
        const record = fetchRow(db, childEntity, row.id) as RecordData;
        if (!ownerInScope(record, ownerIds)) foreign += 1;
        if (child.onDelete !== "detach") walk(childEntity, row.id);
      }
    }
  };
  walk(entity, id);
  if (foreign > 0) {
    throw new HttpError(
      409,
      `Delete blocked: ${foreign} linked record(s) belong to other users`,
      { code: "DELETE_BLOCKED_FOREIGN_CHILDREN", count: foreign },
    );
  }
}

export function deleteRecord(
  db: Db,
  entityName: string,
  id: number,
  actor: string | null,
): RecordData {
  const entity = entityOf(entityName);
  requireWritable(entity);
  try {
    return db.transaction(() => {
      const before = fetchRow(db, entity, id);
      if (!before) throw new HttpError(404, "Record not found");
      // Detached children (contacts of a company) are kept: set the column to
      // NULL and audit each one.
      for (const child of entity.children ?? []) {
        if (child.onDelete !== "detach") continue;
        const childEntity = entityOf(child.entity);
        const ids = db
          .prepare(
            `select "id" from ${quote(childEntity.table)} where ${quote(child.column)} = ?`,
          )
          .all(id) as { id: number }[];
        for (const row of ids) {
          const childBefore = fetchRow(db, childEntity, row.id) as RecordData;
          db.prepare(
            `update ${quote(childEntity.table)} set ${quote(child.column)} = NULL where "id" = ?`,
          ).run(row.id);
          writeAudit(db, {
            actor,
            action: "update",
            entity: childEntity.name,
            recordId: row.id,
            cause: `detach:${entity.name}:${id}`,
            before: childBefore,
            after: fetchRow(db, childEntity, row.id),
          });
        }
      }
      // Audit rows first: if one cannot be written, nothing is deleted.
      for (const child of cascaded(db, entity, id)) {
        writeAudit(db, {
          actor,
          action: "delete",
          entity: child.entity.name,
          recordId: child.id,
          cause: `cascade:${entity.name}:${id}`,
          before: child.record,
        });
      }
      writeAudit(db, {
        actor,
        action: "delete",
        entity: entity.name,
        recordId: id,
        before,
      });
      db.prepare(`delete from ${quote(entity.table)} where "id" = ?`).run(id);
      return before;
    })();
  } catch (error) {
    return translate(error);
  }
}
