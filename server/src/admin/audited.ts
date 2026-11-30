import { writeAudit, type AuditEntry } from "../audit.ts";
import type { Db } from "../db/open.ts";

/**
 * Run a Stalwart call that removes or changes something, with the audit entry
 * written FIRST: if the audit store fails, `run` is never called. A failed call
 * leaves a second marker row so the trail shows the first one did not happen.
 */
export async function auditedCall<T>(
  db: Db,
  entry: Omit<AuditEntry, "recordId"> & { subject: string },
  run: () => Promise<T>,
): Promise<T> {
  const { subject, ...rest } = entry;
  writeAudit(db, { ...rest, recordId: 0 });
  try {
    return await run();
  } catch (error) {
    writeAudit(db, {
      actor: entry.actor,
      action: "update",
      entity: entry.entity,
      recordId: 0,
      cause: `${entry.action}-failed:${subject}`,
    });
    throw error;
  }
}
