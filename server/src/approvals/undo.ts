import { writeAudit } from "../audit.ts";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import { ENTITIES, entityOf } from "../records/entities.ts";
import {
  deleteRecord,
  encode,
  fetchRow,
  quote,
  translate,
  type RecordData,
} from "../records/service.ts";

// Undo of one audit_log entry for CRM records: the "before" snapshot of an
// update or a delete is put back, a create is removed. Refused with 409 when
// the record is no longer the one the entry left behind.

type AuditRow = {
  id: number;
  action: "create" | "update" | "delete";
  entity: string;
  record_id: number;
  before_json: string | null;
  after_json: string | null;
};

export type UndoResult = {
  auditId: number;
  action: "create" | "update" | "delete";
  entity: string;
  recordId: number;
  /** The record as it is after the undo; null when the undo removed it. */
  record: RecordData | null;
};

/** JSON with sorted keys, so two equal records compare equal whatever their key order. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const changed = () =>
  new HttpError(
    409,
    "The record changed since this entry; nothing was undone.",
  );

export function undoAudit(
  db: Db,
  auditId: number,
  actor: string | null,
): UndoResult {
  const row = db
    .prepare(
      "select id, action, entity, record_id, before_json, after_json from audit_log where id = ?",
    )
    .get(auditId) as AuditRow | undefined;
  if (!row) throw new HttpError(404, "Audit entry not found.");
  if (!Object.hasOwn(ENTITIES, row.entity)) {
    throw new HttpError(422, `Entries about ${row.entity} cannot be undone.`);
  }
  const entity = entityOf(row.entity);
  if (entity.readOnly) {
    throw new HttpError(
      422,
      `${entity.name} are held on Stalwart: this entry cannot be undone here.`,
    );
  }
  const before = row.before_json
    ? (JSON.parse(row.before_json) as RecordData)
    : null;
  const after = row.after_json
    ? (JSON.parse(row.after_json) as RecordData)
    : null;
  const id = row.record_id;
  const result = {
    auditId,
    action: row.action,
    entity: entity.name,
    recordId: id,
  };
  const cause = `undo:${auditId}`;

  try {
    if (row.action === "create") {
      const current = fetchRow(db, entity, id);
      if (!current || !after || canonical(current) !== canonical(after))
        throw changed();
      deleteRecord(db, entity.name, id, actor);
      return { ...result, record: null };
    }

    return db.transaction((): UndoResult => {
      const current = fetchRow(db, entity, id);
      if (row.action === "delete") {
        if (!before) throw new HttpError(422, "This entry has no snapshot.");
        if (current) throw changed();
        const names = Object.keys(before).filter((n) =>
          Object.hasOwn(entity.columns, n),
        );
        db.prepare(
          `insert into ${quote(entity.table)} (${names.map(quote).join(", ")}) values (${names.map(() => "?").join(", ")})`,
        ).run(...names.map((n) => encode(entity, n, before[n])));
        const restored = fetchRow(db, entity, id) as RecordData;
        writeAudit(db, {
          actor,
          action: "create",
          entity: entity.name,
          recordId: id,
          cause,
          after: restored,
        });
        return { ...result, record: restored };
      }
      // update
      if (!before || !after)
        throw new HttpError(422, "This entry has no snapshot.");
      if (!current || canonical(current) !== canonical(after)) throw changed();
      const names = Object.keys(before).filter(
        (n) =>
          n !== "id" &&
          Object.hasOwn(entity.columns, n) &&
          canonical(before[n]) !== canonical(after[n]),
      );
      if (names.length > 0) {
        db.prepare(
          `update ${quote(entity.table)} set ${names.map((n) => `${quote(n)} = ?`).join(", ")} where "id" = ?`,
        ).run(...names.map((n) => encode(entity, n, before[n])), id);
      }
      const restored = fetchRow(db, entity, id) as RecordData;
      writeAudit(db, {
        actor,
        action: "update",
        entity: entity.name,
        recordId: id,
        cause,
        before: current,
        after: restored,
      });
      return { ...result, record: restored };
    })();
  } catch (error) {
    return translate(error);
  }
}
