import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { ENTITIES, entityOf } from "../records/entities.ts";
import { RESOURCES, type Resource } from "./defs.ts";

type Row = Record<string, unknown>;

export function resourceOf(path: string): Resource {
  const found = RESOURCES.find((r) => r.path === path);
  if (!found) throw new HttpError(404, "Unknown metadata resource");
  return found;
}

function decode(res: Resource, row: Row): Row {
  const out: Row = { ...row };
  for (const c of res.json)
    if (typeof out[c] === "string") out[c] = JSON.parse(out[c]) as unknown;
  for (const c of res.bools) out[c] = out[c] === 1;
  return out;
}

function encode(res: Resource, name: string, value: unknown): unknown {
  if (value === null) return null;
  if (res.bools.includes(name)) return value ? 1 : 0;
  return res.json.includes(name) ? JSON.stringify(value) : value;
}

function fetch(db: Db, res: Resource, id: number): Row | undefined {
  const row = db.prepare(`select * from ${res.table} where id = ?`).get(id) as
    Row | undefined;
  return row && decode(res, row);
}

function parse(res: Resource, input: unknown): Row {
  const result = res.schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      422,
      result.error.issues
        .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
        .join("; "),
    );
  }
  return result.data;
}

function translate(error: unknown): never {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT")) {
    throw new HttpError(409, "The change conflicts with existing metadata");
  }
  throw error;
}

function checkPipeline(db: Db, data: Row): void {
  if (
    data["pipeline_id"] !== undefined &&
    !db
      .prepare("select 1 from pipeline_defs where id = ?")
      .get(data["pipeline_id"])
  ) {
    throw new HttpError(422, "pipeline_id: no such pipeline");
  }
}

const audited = (res: Resource) => `meta:${res.path}`;

export function listDefs(db: Db, res: Resource): Row[] {
  return (
    db
      .prepare(`select * from ${res.table} order by ${res.orderBy}`)
      .all() as Row[]
  ).map((row) => decode(res, row));
}

export function getDef(db: Db, res: Resource, id: number): Row {
  const row = fetch(db, res, id);
  if (!row) throw new HttpError(404, "Definition not found");
  return row;
}

export function createDef(
  db: Db,
  res: Resource,
  body: unknown,
  actor: string | null,
): Row {
  const data = parse(res, body);
  checkPipeline(db, data);
  const names = Object.keys(data);
  try {
    return db.transaction(() => {
      const info = db
        .prepare(
          `insert into ${res.table} (${names.join(", ")}) values (${names.map(() => "?").join(", ")})`,
        )
        .run(...(names.map((n) => encode(res, n, data[n])) as never[]));
      const id = Number(info.lastInsertRowid);
      const after = fetch(db, res, id) as Row;
      writeAudit(db, {
        actor,
        action: "create",
        entity: audited(res),
        recordId: id,
        after,
      });
      return after;
    })();
  } catch (error) {
    return translate(error);
  }
}

export function updateDef(
  db: Db,
  res: Resource,
  id: number,
  body: unknown,
  actor: string | null,
): Row {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new HttpError(422, "body: must be an object");
  const patch = body as Row;
  if (Object.keys(patch).length === 0)
    throw new HttpError(422, "body: no field to update");
  try {
    return db.transaction(() => {
      const before = getDef(db, res, id);
      for (const name of res.immutable) {
        if (name in patch && patch[name] !== before[name])
          throw new HttpError(422, `${name}: cannot be changed`);
      }
      const { id: _id, created_at: _at, ...current } = before;
      const data = parse(res, { ...current, ...patch });
      checkPipeline(db, data);
      const names = Object.keys(data);
      db.prepare(
        `update ${res.table} set ${names.map((n) => `${n} = ?`).join(", ")} where id = ?`,
      ).run(...(names.map((n) => encode(res, n, data[n])) as never[]), id);
      const after = fetch(db, res, id) as Row;
      writeAudit(db, {
        actor,
        action: "update",
        entity: audited(res),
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

/**
 * Remove a deleted field's key from every record of its entity. Runs in the
 * delete transaction; one audit row per record touched.
 */
function purgeFieldValues(db: Db, field: Row, actor: string | null): void {
  const entity = entityOf(String(field["entity"]));
  const path = `$."${String(field["key"])}"`;
  const rows = db
    .prepare(
      `select * from ${entity.table} where json_type(custom_data, ?) is not null`,
    )
    .all(path) as Row[];
  for (const row of rows) {
    writeAudit(db, {
      actor,
      action: "update",
      entity: entity.name,
      recordId: row["id"] as number,
      cause: `purge:fields:${String(field["id"])}`,
      before: row,
    });
  }
  db.prepare(
    `update ${entity.table} set custom_data = json_remove(custom_data, ?) where json_type(custom_data, ?) is not null`,
  ).run(path, path);
}

export function deleteDef(
  db: Db,
  res: Resource,
  id: number,
  actor: string | null,
): Row {
  return db.transaction(() => {
    const before = getDef(db, res, id);
    if (res.path === "fields") purgeFieldValues(db, before, actor);
    if (res.path === "pipelines") {
      // Stages go with their pipeline through the foreign key; audit each one.
      const stages = resourceOf("stages");
      for (const stage of listDefs(db, stages).filter(
        (s) => s["pipeline_id"] === id,
      )) {
        writeAudit(db, {
          actor,
          action: "delete",
          entity: audited(stages),
          recordId: stage["id"] as number,
          cause: `cascade:pipelines:${id}`,
          before: stage,
        });
      }
    }
    writeAudit(db, {
      actor,
      action: "delete",
      entity: audited(res),
      recordId: id,
      before,
    });
    db.prepare(`delete from ${res.table} where id = ?`).run(id);
    return before;
  })();
}

/** An entity with its custom fields, as the front needs to build forms. */
export function entitySchema(db: Db, name: string): Row {
  const def = db
    .prepare("select name, label from entity_defs where name = ?")
    .get(name) as Row | undefined;
  if (!def || !Object.hasOwn(ENTITIES, name))
    throw new HttpError(404, "Entity not found");
  const fields = listDefs(db, resourceOf("fields")).filter(
    (f) => f["entity"] === name,
  );
  return { ...def, fields };
}
