// AI-1: the write side of the agent events feed (migration 0065). The readers
// are feed.ts (the scan) and routes.ts (the long-poll route). Record events are
// written from the audit funnel (audit.ts), so every audited mutation of a
// records entity produces one, in the same transaction; approval events from
// the approve/reject route; mail events from the mail feed subscriber
// (mailEvents.ts).

import type { Db } from "../db/open.ts";
import { ENTITIES } from "../records/entities.ts";

/**
 * Entities whose mutations become record events: the generic records API, not
 * its summary views (never written) and not the other audited tables
 * (pending_actions, stalwart_*, quotes, ...), which have no records route an
 * agent could refetch through.
 */
const RECORD_ENTITIES = new Set(
  Object.keys(ENTITIES).filter((name) => !name.endsWith("_summary")),
);

const insert = (db: Db, kind: string, userId: number | null, data: unknown) =>
  db
    .prepare(
      "insert into agent_events (kind, user_id, data_json) values (?, ?, ?)",
    )
    .run(kind, userId, JSON.stringify(data));

/** One record event per audited create/update of a records entity. */
export function recordEvent(
  db: Db,
  entry: { action: string; entity: string; recordId: number },
): void {
  if (entry.action !== "create" && entry.action !== "update") return;
  if (!RECORD_ENTITIES.has(entry.entity)) return;
  insert(db, "record", null, {
    entity: entry.entity,
    recordId: entry.recordId,
    action: entry.action,
  });
}

/**
 * One event when a held action is resolved: rejected outright, or approved and
 * then replayed (the outcome and its result ride along). No owner, no event:
 * an event without a user would read as a global one.
 */
export function approvalEvent(
  db: Db,
  event: {
    userId: number | null;
    approvalId: number;
    decision: "approved" | "rejected";
    outcome?: "executed" | "failed";
    resultStatus?: number;
    resultBody?: string;
  },
): void {
  if (event.userId === null) return;
  const data: Record<string, unknown> = {
    approvalId: event.approvalId,
    decision: event.decision,
  };
  if (event.outcome !== undefined) data["outcome"] = event.outcome;
  if (event.resultStatus !== undefined)
    data["resultStatus"] = event.resultStatus;
  if (event.resultBody !== undefined) data["resultBody"] = event.resultBody;
  insert(db, "approval", event.userId, data);
}
