import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import {
  RESERVED_KEYS,
  createObjectBody,
  patchObjectBody,
  type ObjectField,
} from "./objectDefs.ts";
import type { z } from "zod";

export type CustomObject = {
  id: number;
  key: string;
  label: string;
  label_plural: string;
  fields: ObjectField[];
  created_at: string;
  record_count: number;
};
type ObjectRow = Omit<CustomObject, "fields" | "record_count"> & {
  fields: string;
};

const SELECT = `select o.*, (select count(*) from custom_records r where r.object_id = o.id) as record_count from custom_objects o`;

function decode(row: ObjectRow & { record_count: number }): CustomObject {
  return { ...row, fields: JSON.parse(row.fields) as ObjectField[] };
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  throw new HttpError(
    422,
    r.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; "),
  );
}

function checkFields(fields: ObjectField[]): void {
  const reserved = fields.find((f) => RESERVED_KEYS.has(f.key));
  if (reserved)
    throw new HttpError(422, `fields: "${reserved.key}" is reserved`);
}

export function listObjects(db: Db): CustomObject[] {
  return (
    db.prepare(`${SELECT} order by o.id`).all() as (ObjectRow & {
      record_count: number;
    })[]
  ).map(decode);
}

export function getObject(db: Db, key: string): CustomObject {
  const row = db.prepare(`${SELECT} where o.key = ?`).get(key) as
    (ObjectRow & { record_count: number }) | undefined;
  if (!row) throw new HttpError(404, "Custom object not found");
  return decode(row);
}

export function createObject(
  db: Db,
  input: unknown,
  actor: string | null,
): CustomObject {
  const body = parse(createObjectBody, input);
  checkFields(body.fields);
  return db.transaction(() => {
    if (db.prepare("select 1 from custom_objects where key = ?").get(body.key))
      throw new HttpError(409, "An object with this key already exists");
    const id = db
      .prepare(
        "insert into custom_objects (key, label, label_plural, fields) values (?, ?, ?, ?)",
      )
      .run(body.key, body.label, body.label_plural, JSON.stringify(body.fields))
      .lastInsertRowid as number;
    const created = getObject(db, body.key);
    writeAudit(db, {
      actor,
      action: "create",
      entity: "meta:objects",
      recordId: id,
      after: created,
    });
    return created;
  })();
}

export function updateObject(
  db: Db,
  key: string,
  input: unknown,
  actor: string | null,
): CustomObject {
  const patch = parse(patchObjectBody, input);
  return db.transaction(() => {
    const before = getObject(db, key);
    if (patch.fields) {
      checkFields(patch.fields);
      for (const old of before.fields) {
        const next = patch.fields.find((f) => f.key === old.key);
        if (next && (next.type !== old.type || next.target !== old.target))
          throw new HttpError(
            422,
            `fields.${old.key}: the type of an existing field cannot change`,
          );
      }
    }
    db.prepare(
      "update custom_objects set label = ?, label_plural = ?, fields = ? where id = ?",
    ).run(
      patch.label ?? before.label,
      patch.label_plural ?? before.label_plural,
      JSON.stringify(patch.fields ?? before.fields),
      before.id,
    );
    const after = getObject(db, key);
    writeAudit(db, {
      actor,
      action: "update",
      entity: "meta:objects",
      recordId: before.id,
      before,
      after,
    });
    return after;
  })();
}

/** Deleting an object with records needs `confirm`; the audit entry keeps the count. */
export function deleteObject(
  db: Db,
  key: string,
  confirm: boolean,
  actor: string | null,
): CustomObject {
  return db.transaction(() => {
    const before = getObject(db, key);
    if (before.record_count > 0 && !confirm)
      throw new HttpError(
        409,
        `This object holds ${before.record_count} record(s): confirm the deletion with confirm=true`,
      );
    db.prepare("delete from custom_objects where id = ?").run(before.id);
    writeAudit(db, {
      actor,
      action: "delete",
      entity: "meta:objects",
      recordId: before.id,
      cause:
        before.record_count > 0
          ? `${before.record_count} records deleted`
          : null,
      before,
    });
    return before;
  })();
}
