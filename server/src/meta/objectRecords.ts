import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { getObject, type CustomObject } from "./objects.ts";
import type { ObjectField } from "./objectDefs.ts";

export type CustomRecord = {
  id: number;
  object_key: string;
  owner_id: number | null;
  title: string;
  /** Field values by key; a link field holds the id of its target, or null. */
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};
type Row = {
  id: number;
  owner_id: number | null;
  title: string;
  data: string;
  created_at: string;
  updated_at: string;
};
type Link = { record_id: number; field_key: string; target_id: number };

const TABLES = { contact: "contact_refs", company: "companies", deal: "deals" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isDate = (v: string): boolean =>
  DATE.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

function typeError(f: ObjectField, v: unknown): string | null {
  switch (f.type) {
    case "text":
      return typeof v === "string" && v.length <= 5000
        ? null
        : "must be a string of at most 5000 characters";
    case "number":
      return typeof v === "number" && Number.isFinite(v)
        ? null
        : "must be a number";
    case "date":
      return typeof v === "string" && isDate(v)
        ? null
        : "must be a date as YYYY-MM-DD";
    case "choice":
      return typeof v === "string" && f.options?.includes(v)
        ? null
        : "must be one of the options";
    case "link":
      return Number.isInteger(v) && (v as number) > 0
        ? null
        : "must be the id of a record";
  }
}

/** Validate `values` against the fields; `full` requires every required field. */
function validate(
  db: Db,
  object: CustomObject,
  values: unknown,
  full: boolean,
): Record<string, unknown> {
  if (values === null || typeof values !== "object" || Array.isArray(values))
    throw new HttpError(422, "data: must be an object");
  const input = values as Record<string, unknown>;
  const errors: string[] = [];
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input))
    if (!object.fields.some((f) => f.key === key))
      errors.push(`data.${key}: unknown field`);
  for (const f of object.fields) {
    const v = input[f.key];
    if (v === undefined) {
      if (full && f.required) errors.push(`data.${f.key}: required`);
      continue;
    }
    if (v === null) {
      if (f.required) errors.push(`data.${f.key}: required`);
      else out[f.key] = null;
      continue;
    }
    const bad = typeError(f, v);
    if (bad) errors.push(`data.${f.key}: ${bad}`);
    else if (
      f.type === "link" &&
      !db
        .prepare(`select 1 from ${TABLES[f.target!]} where id = ?`)
        .get(v as number)
    )
      errors.push(`data.${f.key}: no such ${f.target}`);
    else out[f.key] = v;
  }
  if (errors.length) throw new HttpError(422, errors.join("; "));
  return out;
}

const split = (object: CustomObject, values: Record<string, unknown>) => {
  const data: Record<string, unknown> = {};
  const links: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(values))
    if (object.fields.find((f) => f.key === k)?.type === "link")
      links[k] = v as number | null;
    else data[k] = v;
  return { data, links };
};

const titleOf = (object: CustomObject, data: Record<string, unknown>) => {
  const first = object.fields.find((f) => f.type === "text");
  const v = first ? data[first.key] : undefined;
  return typeof v === "string" ? v.slice(0, 200) : "";
};

function hydrate(object: CustomObject, rows: Row[], db: Db): CustomRecord[] {
  if (rows.length === 0) return [];
  const links = db
    .prepare(
      `select record_id, field_key, target_id from custom_record_links where record_id in (${rows.map(() => "?").join(",")})`,
    )
    .all(...rows.map((r) => r.id)) as Link[];
  return rows.map((r) => {
    const data = JSON.parse(r.data) as Record<string, unknown>;
    for (const f of object.fields) if (f.type === "link") data[f.key] = null;
    for (const l of links)
      if (l.record_id === r.id) data[l.field_key] = l.target_id;
    return {
      id: r.id,
      object_key: object.key,
      owner_id: r.owner_id,
      title: r.title,
      data,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  });
}

function writeLinks(
  db: Db,
  object: CustomObject,
  id: number,
  links: Record<string, number | null>,
) {
  for (const k of Object.keys(links))
    db.prepare(
      "delete from custom_record_links where record_id = ? and field_key = ?",
    ).run(id, k);
  for (const [k, target] of Object.entries(links)) {
    if (target === null) continue;
    const f = object.fields.find((x) => x.key === k)!;
    db.prepare(
      "insert into custom_record_links (record_id, field_key, target_type, target_id) values (?, ?, ?, ?)",
    ).run(id, k, f.target, target);
  }
}

const entityOf = (o: CustomObject) => `custom:${o.key}`;

function fetchRow(db: Db, object: CustomObject, id: number): Row {
  const row = db
    .prepare("select * from custom_records where id = ? and object_id = ?")
    .get(id, object.id) as Row | undefined;
  if (!row) throw new HttpError(404, "Record not found");
  return row;
}

export type ListOptions = {
  q?: string;
  limit: number;
  offset: number;
  /** Only records whose link field `field` points at the target. */
  field?: string;
  targetId?: number;
};

export function listRecords(
  db: Db,
  objectKey: string,
  o: ListOptions,
): { total: number; items: CustomRecord[] } {
  const object = getObject(db, objectKey);
  const where = ["r.object_id = ?"];
  const params: (string | number)[] = [object.id];
  if (o.q?.trim()) {
    where.push("r.title like ? escape '\\'");
    params.push(`%${o.q.trim().replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (o.field !== undefined && o.targetId !== undefined) {
    where.push(
      "exists (select 1 from custom_record_links l where l.record_id = r.id and l.field_key = ? and l.target_id = ?)",
    );
    params.push(o.field, o.targetId);
  }
  const clause = where.join(" and ");
  const total = (
    db
      .prepare(`select count(*) as n from custom_records r where ${clause}`)
      .get(...params) as { n: number }
  ).n;
  const rows = db
    .prepare(
      `select r.* from custom_records r where ${clause} order by r.id desc limit ? offset ?`,
    )
    .all(...params, o.limit, o.offset) as Row[];
  return { total, items: hydrate(object, rows, db) };
}

export function getRecord(db: Db, objectKey: string, id: number): CustomRecord {
  const object = getObject(db, objectKey);
  return hydrate(object, [fetchRow(db, object, id)], db)[0]!;
}

export function createRecord(
  db: Db,
  objectKey: string,
  input: { data: unknown; owner_id?: number | null },
  userId: number | null,
  actor: string | null,
): CustomRecord {
  const object = getObject(db, objectKey);
  return db.transaction(() => {
    const values = validate(db, object, input.data, true);
    const { data, links } = split(object, values);
    const owner = input.owner_id === undefined ? userId : input.owner_id;
    const id = db
      .prepare(
        "insert into custom_records (object_id, owner_id, title, data) values (?, ?, ?, ?)",
      )
      .run(object.id, owner, titleOf(object, data), JSON.stringify(data))
      .lastInsertRowid as number;
    writeLinks(db, object, id, links);
    const created = getRecord(db, objectKey, id);
    writeAudit(db, {
      actor,
      action: "create",
      entity: entityOf(object),
      recordId: id,
      after: created,
    });
    return created;
  })();
}

export function updateRecord(
  db: Db,
  objectKey: string,
  id: number,
  input: { data?: unknown; owner_id?: number | null },
  actor: string | null,
): CustomRecord {
  const object = getObject(db, objectKey);
  return db.transaction(() => {
    const row = fetchRow(db, object, id);
    const before = getRecord(db, objectKey, id);
    const values = validate(db, object, input.data ?? {}, false);
    const { data: patch, links } = split(object, values);
    const stored = { ...(JSON.parse(row.data) as Record<string, unknown>) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete stored[k];
      else stored[k] = v;
    }
    db.prepare(
      "update custom_records set owner_id = ?, title = ?, data = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') where id = ?",
    ).run(
      input.owner_id === undefined ? row.owner_id : input.owner_id,
      titleOf(object, stored),
      JSON.stringify(stored),
      id,
    );
    writeLinks(db, object, id, links);
    const after = getRecord(db, objectKey, id);
    writeAudit(db, {
      actor,
      action: "update",
      entity: entityOf(object),
      recordId: id,
      before,
      after,
    });
    return after;
  })();
}

export function deleteRecord(
  db: Db,
  objectKey: string,
  id: number,
  actor: string | null,
): CustomRecord {
  const object = getObject(db, objectKey);
  return db.transaction(() => {
    fetchRow(db, object, id);
    const before = getRecord(db, objectKey, id);
    db.prepare("delete from custom_records where id = ?").run(id);
    writeAudit(db, {
      actor,
      action: "delete",
      entity: entityOf(object),
      recordId: id,
      before,
    });
    return before;
  })();
}
