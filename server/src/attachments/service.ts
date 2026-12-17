import { writeAudit } from "../audit.ts";
import type { Access } from "../auth/roles.ts";
import type { Db } from "../db/open.ts";
import { ownerInScope } from "../records/service.ts";
import { FILE_ID, removeFile } from "./files.ts";

/**
 * Every column that can hold an uploaded file (the successor of the `refs`
 * list of the old `delete_note_attachments` function). A column missing here
 * would lose its files when a note drops a file they share.
 */
export const REFERENCING_COLUMNS: readonly (readonly [string, string])[] = [
  ["contact_notes", "attachments"],
  ["deal_notes", "attachments"],
  ["companies", "logo"],
  ["contact_refs", "avatar"],
  ["sales", "avatar"],
];

export type AttachmentRow = {
  id: number;
  file_id: string;
  name: string;
  mime: string;
  size: number;
  created_at: string;
  created_by: string | null;
};

export function findAttachment(
  db: Db,
  fileId: string,
): AttachmentRow | undefined {
  return db
    .prepare("select * from attachments where file_id = ?")
    .get(fileId) as AttachmentRow | undefined;
}

/**
 * True when a stored row still mentions the file. The identifier is 128 random
 * bits, so a plain substring search over the JSON text cannot hit by chance.
 */
export function isReferenced(db: Db, fileId: string): boolean {
  return REFERENCING_COLUMNS.some(
    ([table, column]) =>
      db
        .prepare(
          `select 1 from "${table}" where instr("${column}", ?) > 0 limit 1`,
        )
        .get(fileId) !== undefined,
  );
}

/** Entity whose read right covers each referencing table. */
const READ_ENTITY: Record<string, string> = {
  contact_refs: "contacts",
  sales: "users",
};

/**
 * True when the caller can read at least one record that references the file.
 * Without an access (no role to apply) any referencing record counts; a file
 * no record references is never readable.
 */
export function canReadAttachment(
  db: Db,
  access: Access | undefined,
  fileId: string,
): boolean {
  return REFERENCING_COLUMNS.some(([table, column]) => {
    const grant = access
      ? access.grant(READ_ENTITY[table] ?? table, "read")
      : { ownerIds: null };
    if (!grant) return false;
    const rows = db
      .prepare(`select * from "${table}" where instr("${column}", ?) > 0`)
      .all(fileId) as Record<string, unknown>[];
    return rows.some((row) => ownerInScope(row, grant.ownerIds));
  });
}

/** The identifiers of known attachments mentioned anywhere in `value`. */
export function attachmentIdsIn(db: Db, value: unknown): string[] {
  const text = JSON.stringify(value ?? null);
  const found = new Set(text.match(/[0-9a-f]{32}/g) ?? []);
  return [...found].filter(
    (id) => FILE_ID.test(id) && findAttachment(db, id) !== undefined,
  );
}

/**
 * Delete the given files that no row references any more. Call it after the
 * change that dropped a reference is saved: a file another row still uses is
 * kept. Returns the identifiers deleted.
 */
export async function releaseUnreferenced(
  db: Db,
  dir: string,
  fileIds: readonly string[],
  actor: string | null,
): Promise<string[]> {
  const deleted: string[] = [];
  for (const fileId of fileIds) {
    const row = findAttachment(db, fileId);
    if (!row || isReferenced(db, fileId)) continue;
    db.transaction(() => {
      db.prepare("delete from attachments where id = ?").run(row.id);
      writeAudit(db, {
        actor,
        action: "delete",
        entity: "attachments",
        recordId: row.id,
        before: row,
      });
    })();
    await removeFile(dir, fileId);
    deleted.push(fileId);
  }
  return deleted;
}

/**
 * After a change that updated or deleted rows (cascades included), release the
 * files their previous state mentioned. `mark` is the last audit id seen
 * before the change; the audit rows written since hold those previous states.
 */
export async function releaseAfter(
  db: Db,
  dir: string,
  mark: number,
  actor: string | null,
): Promise<void> {
  const rows = db
    .prepare(
      "select before_json from audit_log where id > ? and entity != 'attachments' and before_json is not null",
    )
    .all(mark) as { before_json: string }[];
  const ids = new Set(rows.flatMap((r) => attachmentIdsIn(db, r.before_json)));
  await releaseUnreferenced(db, dir, [...ids], actor);
}

export function auditMark(db: Db): number {
  const row = db.prepare("select max(id) as id from audit_log").get() as {
    id: number | null;
  };
  return row.id ?? 0;
}
