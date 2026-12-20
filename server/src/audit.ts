import type { Db } from "./db/open.ts";
import { recordEvent } from "./agentEvents/events.ts";

export type AuditEntry = {
  actor: string | null;
  action: "create" | "update" | "delete";
  entity: string;
  recordId: number;
  /** Set when a foreign key cascade removed the row. */
  cause?: string | null;
  before?: unknown;
  after?: unknown;
};

/**
 * Append one audit row. Call it inside the same transaction as the mutation so
 * a failing audit write rolls the mutation back (C3 relies on this too).
 */
export function writeAudit(db: Db, entry: AuditEntry): void {
  db.prepare(
    `insert into audit_log (actor, action, entity, record_id, cause, before_json, after_json)
     values (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.actor,
    entry.action,
    entry.entity,
    entry.recordId,
    entry.cause ?? null,
    entry.before === undefined ? null : JSON.stringify(entry.before),
    entry.after === undefined ? null : JSON.stringify(entry.after),
  );
  // AI-1: the same transaction feeds the agent events (record created/updated).
  recordEvent(db, entry);
}
