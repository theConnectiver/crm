// Mail trigger (PUSH-4, PRD 14): a push when new mail reaches a user's inbox.
//
// Design (spike PUSH-stalwart-change-feeds, "fallback design"): one cursor per
// user in `push_cursors` (kind "mail") holding the newest `receivedAt` seen and
// the ids received at that very instant (JMAP `after` is inclusive, so the ids
// stop a tie from being notified twice). Each poll runs `Email/query` on the
// inbox with `after: cursor`, oldest first, then `Email/get`. A first poll with
// no cursor only sets it to "now" and notifies nothing.
//
// The cursor is saved BEFORE the push is sent: a crash or restart can lose one
// notification but never repeats one. Known limit: a message delivered with a
// `receivedAt` older than the cursor (a delayed or backdated delivery) is not
// notified, because it sorts before what was already seen.
//
// Only users with an active subscription, the mail switch on and an enabled
// account are polled. One user failing never stops the others.

import type { Db } from "../../db/open.ts";
import { getEmails, queryEmails } from "../../mail/jmap/email.ts";
import { listMailboxes } from "../../mail/jmap/mailbox.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { PushPayload, PushSender } from "../sender.ts";
import type { PushTrigger } from "./types.ts";

export const MAIL_POLL_INTERVAL_MS = 60_000;
const PAGE = 50;
const CONCURRENCY = 4;
const KIND = "mail";
const MAX_TITLE = 60;
const MAX_BODY = 140;
const NO_SUBJECT = "(sans objet)";

type Cursor = { receivedAt: string; ids: string[] };
type UserRow = {
  id: number;
  stalwart_account_id: string;
  email: string;
};
type Message = {
  id: string;
  receivedAt: string;
  from: string;
  name: string;
  subject: string;
};

export type MailTriggerDeps = {
  db: Db;
  sender: PushSender;
  /** The administration client, read per poll so a reconfigured one is used. */
  admin: () => StalwartAdminClient;
  log?: { warn: (msg: string) => void };
};

// The whole JSON payload must stay under 1024 bytes. A JSON-escaped character
// takes up to 6 bytes (control characters), so the title and body are clipped
// by the bytes of their JSON-escaped form, not by characters.
const MAX_TITLE_BYTES = 200;
const MAX_BODY_BYTES = 500;
const MAX_URL_LENGTH = 200;
const jsonBytes = (text: string) => Buffer.byteLength(JSON.stringify(text)) - 2;

const clip = (text: string, maxChars: number, maxBytes: number) => {
  const chars = Array.from(text);
  const fits = (s: string) => jsonBytes(s) <= maxBytes;
  if (chars.length <= maxChars && fits(text)) return text;
  let out = chars.slice(0, maxChars - 1).join("");
  while (out !== "" && !fits(`${out}…`))
    out = Array.from(out).slice(0, -1).join("");
  return `${out}…`;
};

const str = (value: unknown): string =>
  typeof value === "string" ? value : "";

function readCursor(db: Db, userId: number): Cursor | null {
  const row = db
    .prepare("select state from push_cursors where user_id = ? and kind = ?")
    .get(userId, KIND) as { state: string } | undefined;
  if (!row) return null;
  try {
    const state = JSON.parse(row.state) as Partial<Cursor>;
    if (typeof state.receivedAt === "string" && Array.isArray(state.ids)) {
      return { receivedAt: state.receivedAt, ids: state.ids.map(String) };
    }
  } catch {
    // fall through: a damaged cursor restarts from now
  }
  return null;
}

function writeCursor(db: Db, userId: number, cursor: Cursor, now: Date) {
  db.prepare(
    `insert into push_cursors (user_id, kind, state, updated_at) values (?, ?, ?, ?)
     on conflict (user_id, kind) do update set state = excluded.state, updated_at = excluded.updated_at`,
  ).run(userId, KIND, JSON.stringify(cursor), now.toISOString());
}

/** The cursor after seeing `seen` (every message returned, notified or not). */
function advance(cursor: Cursor, seen: Message[]): Cursor {
  let { receivedAt, ids } = cursor;
  let at = Date.parse(receivedAt);
  for (const m of seen) {
    const t = Date.parse(m.receivedAt);
    if (t > at) {
      at = t;
      receivedAt = m.receivedAt;
      ids = [m.id];
    } else if (t === at && !ids.includes(m.id)) {
      ids = [...ids, m.id];
    }
  }
  return { receivedAt, ids };
}

function payloadFor(messages: Message[]): PushPayload {
  const [first] = messages;
  if (messages.length === 1 && first) {
    const url = `/mail?message=${encodeURIComponent(first.id)}`;
    return {
      title: clip(first.name || first.from, MAX_TITLE, MAX_TITLE_BYTES),
      body: clip(first.subject || NO_SUBJECT, MAX_BODY, MAX_BODY_BYTES),
      url: url.length > MAX_URL_LENGTH ? "/mail" : url,
      tag: "mail",
    };
  }
  return {
    title: "COSMO CRM",
    body: `${messages.length} nouveaux messages`,
    url: "/mail",
    tag: "mail",
  };
}

export function createMailTrigger(deps: MailTriggerDeps): PushTrigger {
  const { db, sender } = deps;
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

  async function pollUser(row: UserRow, now: Date): Promise<void> {
    const cursor = readCursor(db, row.id);
    if (!cursor) {
      writeCursor(db, row.id, { receivedAt: now.toISOString(), ids: [] }, now);
      return;
    }
    const admin = deps.admin();
    const accountId = row.stalwart_account_id;
    const mailboxId = await inboxOf(admin, accountId);
    if (!mailboxId) return;
    const page = await queryEmails(admin, accountId, {
      mailboxId,
      after: cursor.receivedAt,
      sortBy: "receivedAt",
      ascending: true,
      limit: PAGE,
    });
    const fresh = page.ids.filter((id) => !cursor.ids.includes(id));
    const emails = await getEmails(admin, accountId, fresh, [
      "id",
      "from",
      "subject",
      "receivedAt",
      "keywords",
    ]);
    const messages: (Message & { skip: boolean })[] = emails.map((e) => {
      const from = (Array.isArray(e.from) ? e.from[0] : null) as {
        name?: unknown;
        email?: unknown;
      } | null;
      const keywords = (e.keywords ?? {}) as Record<string, unknown>;
      return {
        id: str(e.id),
        receivedAt: str(e.receivedAt),
        from: str(from?.email),
        name: str(from?.name),
        subject: str(e.subject).trim(),
        skip: keywords.$seen === true || keywords.$draft === true,
      };
    });
    const valid = messages.filter(
      (m) => !Number.isNaN(Date.parse(m.receivedAt)),
    );
    if (valid.length === 0) return;
    // Saved before the send: a restart never repeats a notification.
    writeCursor(db, row.id, advance(cursor, valid), now);
    const own = row.email.trim().toLowerCase();
    const toNotify = valid.filter(
      (m) => !m.skip && m.from.trim().toLowerCase() !== own,
    );
    if (toNotify.length === 0) return;
    await sender.sendToUser(row.id, payloadFor(toNotify), {
      topic: "mail",
      urgency: "normal",
    });
  }

  return {
    name: "mail",
    intervalMs: MAIL_POLL_INTERVAL_MS,
    async run(now) {
      const users = db
        .prepare(
          `select u.id, u.stalwart_account_id, u.email
           from users u
           left join push_prefs p on p.user_id = u.id
           where u.disabled_at is null
             and coalesce(p.mail, 1) = 1
             and exists (select 1 from push_subscriptions s where s.user_id = u.id)
           order by u.id`,
        )
        .all() as UserRow[];
      let next = 0;
      const worker = async () => {
        while (next < users.length) {
          const row = users[next++]!;
          try {
            await pollUser(row, now);
          } catch (error) {
            const name = error instanceof Error ? error.name : "Error";
            deps.log?.warn(
              `push: mail poll failed for user ${row.id} (${name})`,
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
