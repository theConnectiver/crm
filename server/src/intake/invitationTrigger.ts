// TEMPORARY own trigger for the invitation scanner (INT-3, amended 2026-12-04
// by D-H4). HUB-11 replaces it with the shared per-user mail feed and deletes
// this file and its cursor; the scanner and the acceptance tests stay.
//
// One cursor per user in `intake_cursors` (kind "invitation") holds the newest
// `receivedAt` seen and the ids received at that very instant (JMAP `after` is
// inclusive). A first pass with no cursor only sets it to "now": old mail is
// never handled. The cursor moves past a message only once it is handled, so a
// Stalwart outage delays the scan and loses nothing; a message that fails five
// passes in a row is recorded as failed and skipped, so one bad message never
// blocks the inbox. Users with the switch off are not read, and their cursor is
// dropped, so switching on again starts from then, not from the past.
//
// One user failing never stops the others.

import type { Db } from "../db/open.ts";
import { getEmails, queryEmails } from "../mail/jmap/email.ts";
import { listMailboxes } from "../mail/jmap/mailbox.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import {
  record,
  scanMessage,
  type IntakeUser,
  type ScanDeps,
} from "./invitationScanner.ts";

export const INVITATION_POLL_INTERVAL_MS = 30_000;
const PAGE = 50;
const MAX_PAGES_PER_PASS = 10;
const CONCURRENCY = 4;
const MAX_ATTEMPTS = 5;
const KIND = "invitation";

type Cursor = {
  receivedAt: string;
  ids: string[];
  retry?: { id: string; attempts: number };
};
type UserRow = { id: number; stalwart_account_id: string; email: string };

export type InvitationTriggerDeps = ScanDeps & {
  log?: { warn: (msg: string) => void };
};

/** Same shape as a push trigger, which is what the scheduler runs. */
export type IntakeTrigger = {
  name: string;
  intervalMs: number;
  run(now: Date): Promise<void>;
};

function readCursor(db: Db, userId: number): Cursor | null {
  const row = db
    .prepare("select state from intake_cursors where user_id = ? and kind = ?")
    .get(userId, KIND) as { state: string } | undefined;
  if (!row) return null;
  try {
    const state = JSON.parse(row.state) as Partial<Cursor>;
    if (typeof state.receivedAt === "string" && Array.isArray(state.ids)) {
      return {
        receivedAt: state.receivedAt,
        ids: state.ids.map(String),
        ...(state.retry ? { retry: state.retry } : {}),
      };
    }
  } catch {
    // fall through: a damaged cursor restarts from now
  }
  return null;
}

function writeCursor(db: Db, userId: number, cursor: Cursor, now: Date) {
  db.prepare(
    `insert into intake_cursors (user_id, kind, state, updated_at) values (?, ?, ?, ?)
     on conflict (user_id, kind) do update set state = excluded.state, updated_at = excluded.updated_at`,
  ).run(userId, KIND, JSON.stringify(cursor), now.toISOString());
}

/** The cursor once this message is handled. */
function pass(cursor: Cursor, id: string, receivedAt: string): Cursor {
  const at = Date.parse(cursor.receivedAt);
  const t = Date.parse(receivedAt);
  if (t > at) return { receivedAt, ids: [id] };
  return {
    receivedAt: cursor.receivedAt,
    ids: cursor.ids.includes(id) ? cursor.ids : [...cursor.ids, id],
  };
}

export function createInvitationTrigger(
  deps: InvitationTriggerDeps,
): IntakeTrigger {
  const { db } = deps;
  const inboxIds = new Map<string, string>();

  async function inboxOf(admin: StalwartAdminClient, accountId: string) {
    const cached = inboxIds.get(accountId);
    if (cached) return cached;
    const inbox = (await listMailboxes(admin, accountId)).find(
      (m) => m.role === "inbox",
    );
    if (!inbox) return null;
    inboxIds.set(accountId, inbox.id);
    return inbox.id;
  }

  async function scanUser(row: UserRow, now: Date): Promise<void> {
    let cursor = readCursor(db, row.id);
    if (!cursor) {
      writeCursor(db, row.id, { receivedAt: now.toISOString(), ids: [] }, now);
      return;
    }
    const user: IntakeUser = {
      id: row.id,
      accountId: row.stalwart_account_id,
      email: row.email,
    };
    const admin = deps.admin();
    const mailboxId = await inboxOf(admin, user.accountId);
    if (!mailboxId) return;

    for (let round = 0; round < MAX_PAGES_PER_PASS; round++) {
      const page = await queryEmails(admin, user.accountId, {
        mailboxId,
        after: cursor.receivedAt,
        sortBy: "receivedAt",
        ascending: true,
        limit: PAGE,
      });
      const known = new Set(cursor.ids);
      const fresh = page.ids.filter((id) => !known.has(id));
      if (fresh.length === 0) return;
      const emails = await getEmails(admin, user.accountId, fresh, [
        "id",
        "receivedAt",
      ]);
      const messages = emails
        .map((e) => ({
          id: String(e.id),
          receivedAt: typeof e.receivedAt === "string" ? e.receivedAt : "",
        }))
        .filter((m) => !Number.isNaN(Date.parse(m.receivedAt)))
        .sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));
      if (messages.length === 0) return;

      for (const message of messages) {
        try {
          await scanMessage(deps, user, message.id);
        } catch (error) {
          const attempts =
            cursor.retry?.id === message.id ? cursor.retry.attempts + 1 : 1;
          if (attempts < MAX_ATTEMPTS) {
            writeCursor(
              db,
              row.id,
              { ...cursor, retry: { id: message.id, attempts } },
              now,
            );
            throw error;
          }
          record(db, user, message.id, {
            action: "failed",
            reason: error instanceof Error ? error.name : "Error",
          });
        }
        cursor = pass(cursor, message.id, message.receivedAt);
        writeCursor(db, row.id, cursor, now);
      }
      if (page.ids.length < PAGE) return;
    }
  }

  return {
    name: "intake-invitations",
    intervalMs: INVITATION_POLL_INTERVAL_MS,
    async run(now) {
      db.prepare(
        `delete from intake_cursors where kind = ? and user_id in
           (select user_id from intake_prefs where auto_invitations = 0)`,
      ).run(KIND);
      const users = db
        .prepare(
          `select u.id, u.stalwart_account_id, u.email
           from users u
           left join intake_prefs p on p.user_id = u.id
           where u.disabled_at is null and coalesce(p.auto_invitations, 1) = 1
           order by u.id`,
        )
        .all() as UserRow[];
      let next = 0;
      const worker = async () => {
        while (next < users.length) {
          const row = users[next++]!;
          try {
            await scanUser(row, now);
          } catch (error) {
            const name = error instanceof Error ? error.name : "Error";
            deps.log?.warn(
              `intake: invitation scan failed for user ${row.id} (${name})`,
            );
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, users.length) }, worker),
      );
    },
  };
}
