// What a user did with the appointment suggested by one message (INT-7): added
// it or dismissed it. One row per user and message in `intake_log` (kind
// `suggestion`), so the suggestion is not proposed again. Every query is scoped
// to the user, so another user's row is never seen or changed.

import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";

export const SUGGESTION_OUTCOMES = ["dismissed", "inserted"] as const;
export type SuggestionOutcome = (typeof SUGGESTION_OUTCOMES)[number];

type Requester = { principal?: { kind: string; email?: string } };

/** The user behind a browser session; undefined for any other caller. */
export function findUserId(db: Db, request: Requester): number | undefined {
  const p = request.principal;
  if (p?.kind !== "session" || !p.email) return undefined;
  const row = db
    .prepare("select id from users where email = ?")
    .get(p.email) as { id: number } | undefined;
  return row?.id;
}

export function requireUserId(db: Db, request: Requester): number {
  const id = findUserId(db, request);
  if (id === undefined) throw new HttpError(403, "This route needs a session.");
  return id;
}

export function readOutcome(
  db: Db,
  userId: number,
  messageId: string,
): SuggestionOutcome | null {
  const row = db
    .prepare(
      "select action from intake_log where user_id = ? and kind = 'suggestion' and message_id = ?",
    )
    .get(userId, messageId) as { action: string } | undefined;
  return row?.action === "dismissed" || row?.action === "inserted"
    ? row.action
    : null;
}

export function writeOutcome(
  db: Db,
  userId: number,
  messageId: string,
  action: SuggestionOutcome,
  eventId: string | null,
): void {
  db.prepare(
    `insert into intake_log (user_id, kind, message_id, action, event_id)
     values (?, 'suggestion', ?, ?, ?)
     on conflict (user_id, kind, message_id) do update set
       action = excluded.action,
       event_id = excluded.event_id,
       created_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
  ).run(userId, messageId, action, eventId);
}

export function clearOutcome(db: Db, userId: number, messageId: string): void {
  db.prepare(
    "delete from intake_log where user_id = ? and kind = 'suggestion' and message_id = ?",
  ).run(userId, messageId);
}
