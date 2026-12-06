// The mail feed worker (HUB-3, D-H3, D-H4, D-H8). One pass per tick for every
// ACTIVE user (enabled, and either a session seen in the last 30 minutes or a
// push subscription): ONE `Email/query` after the user's cursor over all
// mailboxes, then `Email/get` of headers only, an upsert through the index
// writer (which goes through mailScope) and a hand-over of `{userId, emailIds}`
// to the subscribers. No body, preview or header dump is ever requested.
//
// The cursor lives in the index state: the newest `receivedAt` seen and the ids
// received at that very instant (JMAP `after` is inclusive, so the ids stop a tie
// from being handled twice). A first pass with no cursor only sets it to "now":
// older mail is HUB-4's backfill. The cursor moves only after the upsert, and
// subscribers are called after the cursor is saved (at most once, like push).
// Known limit: a mail delivered with a `receivedAt` older than the cursor is
// found by HUB-4's reconcile, not here.
//
// A failing user backs off (15 s, doubling, capped at 5 min) and never stops
// the others. Errors are logged by name only, never with mail content.

import type { Db } from "../../db/open.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { mailIndexerActor } from "../index/authorizeMailIndexer.ts";
import { createIndexWriter, type MailHeaders } from "../index/indexWriter.ts";
import { mailScope } from "../index/mailScope.ts";
import { getEmails, queryEmails } from "../jmap/email.ts";
import { listMailboxes } from "../jmap/mailbox.ts";
import type { FeedHeader, FeedSubscribers } from "./feedSubscribers.ts";

/** Poll period. Index lag is at most one tick, well under the 20 s budget. */
export const FEED_TICK_MS = 15_000;
/** A session seen within this window counts as open. */
export const SESSION_ACTIVE_MS = 30 * 60_000;
const PAGE = 100;
const MAX_PAGES_PER_TICK = 5;
const CONCURRENCY = 4;
/** A user's pass is abandoned after this; the slot goes to the next user. */
export const POLL_DEADLINE_MS = 10_000;
const BACKOFF_BASE_MS = 15_000;
const BACKOFF_MAX_MS = 5 * 60_000;
/** Mailboxes whose mail is not part of a conversation. */
const SKIPPED_ROLES = new Set(["drafts", "trash", "junk"]);
/** Headers only: never `preview`, `bodyValues`, `textBody`, `htmlBody`, `blobId`. */
const HEADER_PROPERTIES = [
  "id",
  "threadId",
  "mailboxIds",
  "keywords",
  "from",
  "to",
  "cc",
  "subject",
  "receivedAt",
  "hasAttachment",
] as const;

type Cursor = { receivedAt: string; ids: string[] };
type ActiveUser = { id: number; accountId: string };
type Seen = { id: string; receivedAt: string };

export type FeedWorkerDeps = {
  db: Db;
  actor: ReturnType<typeof mailIndexerActor>;
  /** The administration client, read per pass so a reconfigured one is used. */
  admin: () => StalwartAdminClient;
  subscribers: FeedSubscribers;
  log?: { warn: (msg: string) => void };
  /** Per-user deadline in ms (default POLL_DEADLINE_MS). */
  pollDeadlineMs?: number;
};

class FeedDeadlineError extends Error {
  override name = "FeedDeadlineError";
}

export type FeedWorker = {
  /** One pass at `now`; never rejects for a single user's failure. */
  run(now: Date): Promise<void>;
  /** Stops new work and waits for the best-effort lane; call before closing the db. */
  close(): Promise<void>;
};

function parseCursor(text: string | null): Cursor | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Partial<Cursor>;
    if (
      typeof value.receivedAt === "string" &&
      !Number.isNaN(Date.parse(value.receivedAt)) &&
      Array.isArray(value.ids)
    ) {
      return { receivedAt: value.receivedAt, ids: value.ids.map(String) };
    }
  } catch {
    // fall through: a damaged cursor restarts from now
  }
  return null;
}

/** The cursor after seeing `seen` (every message returned, indexed or not). */
function advance(cursor: Cursor, seen: Seen[]): Cursor {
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

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

function addressesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((a) => text((a as { email?: unknown } | null)?.email))
    .filter((a) => a !== "");
}

/** First From entry as `{ name, email }`, empty strings when absent. */
function firstFrom(value: unknown): { name: string; email: string } {
  const first = Array.isArray(value) ? (value[0] as unknown) : null;
  const entry = (first ?? {}) as { name?: unknown; email?: unknown };
  return { name: text(entry.name), email: text(entry.email) };
}

export function createFeedWorker(deps: FeedWorkerDeps): FeedWorker {
  const { db, subscribers, log } = deps;
  const scope = mailScope(db);
  const writer = createIndexWriter(db, deps.actor);
  /** accountId -> mailboxId -> role, refreshed when an unknown mailbox shows up. */
  const roles = new Map<string, Map<string, string | null>>();
  const backoff = new Map<number, { failures: number; nextAt: number }>();

  async function rolesOf(
    admin: StalwartAdminClient,
    accountId: string,
    mailboxIds: string[],
  ): Promise<Map<string, string | null>> {
    let known = roles.get(accountId);
    if (!known || mailboxIds.some((id) => !known!.has(id))) {
      known = new Map(
        (await listMailboxes(admin, accountId)).map((m) => [m.id, m.role]),
      );
      roles.set(accountId, known);
    }
    return known;
  }

  function saveCursor(userId: number, cursor: Cursor, now: Date): void {
    const state = scope.getState(userId);
    scope.setState(
      userId,
      { cursor: JSON.stringify(cursor), backfillPos: state.backfillPos },
      now.getTime(),
    );
  }

  function activeUsers(now: Date): ActiveUser[] {
    const rows = db
      .prepare(
        `select u.id, u.stalwart_account_id as account_id
         from users u
         where u.disabled_at is null
           and (
             exists (select 1 from push_subscriptions s where s.user_id = u.id)
             or exists (select 1 from sessions x
                         where lower(x.email) = lower(u.email)
                           and x.last_seen_at >= ?)
           )
         order by u.id`,
      )
      .all(now.getTime() - SESSION_ACTIVE_MS) as {
      id: number;
      account_id: string;
    }[];
    return rows.map((r) => ({ id: r.id, accountId: r.account_id }));
  }

  async function pollUser(
    user: ActiveUser,
    now: Date,
    isExpired: () => boolean,
  ): Promise<void> {
    let cursor = parseCursor(scope.getState(user.id).cursor);
    if (!cursor) {
      saveCursor(user.id, { receivedAt: now.toISOString(), ids: [] }, now);
      return;
    }
    if (isExpired()) return;
    const admin = deps.admin();
    const changed: string[] = [];
    const changedHeaders: FeedHeader[] = [];
    try {
      for (let round = 0; round < MAX_PAGES_PER_TICK; round++) {
        const page = await queryEmails(admin, user.accountId, {
          sortBy: "receivedAt",
          ascending: true,
          after: cursor.receivedAt,
          limit: PAGE,
        });
        if (isExpired()) return;
        const known = new Set(cursor.ids);
        const fresh = page.ids.filter((id) => !known.has(id));
        if (fresh.length === 0) return;
        const emails = await getEmails(
          admin,
          user.accountId,
          fresh,
          HEADER_PROPERTIES,
        );
        const wanted = emails.flatMap((e) =>
          Object.keys((e.mailboxIds ?? {}) as Record<string, unknown>),
        );
        const roleOf = await rolesOf(admin, user.accountId, wanted);
        if (isExpired()) return;
        const seen: Seen[] = [];
        const rows: MailHeaders[] = [];
        const headers: FeedHeader[] = [];
        for (const e of emails) {
          const id = text(e.id);
          const receivedAt = text(e.receivedAt);
          if (id === "" || Number.isNaN(Date.parse(receivedAt))) continue;
          seen.push({ id, receivedAt });
          const mailboxRoles = Object.entries(
            (e.mailboxIds ?? {}) as Record<string, unknown>,
          )
            .filter(([, inBox]) => inBox === true)
            .map(([mailboxId]) => roleOf.get(mailboxId) ?? null);
          const keywords = (e.keywords ?? {}) as Record<string, unknown>;
          const isDraft = keywords.$draft === true;
          const isSkipped =
            mailboxRoles.length > 0 &&
            mailboxRoles.every((r) => r !== null && SKIPPED_ROLES.has(r));
          if (isDraft || isSkipped) continue;
          const isSent = mailboxRoles.includes("sent");
          rows.push({
            emailId: id,
            threadId: text(e.threadId) || null,
            receivedAt: Date.parse(receivedAt),
            direction: isSent ? "out" : "in",
            mailboxRole: isSent
              ? "sent"
              : (mailboxRoles.find((r) => r !== null) ?? null),
            subject: text(e.subject),
            hasAttachment: e.hasAttachment === true,
            senderVerified: null,
            from: addressesOf(e.from),
            to: addressesOf(e.to),
            cc: addressesOf(e.cc),
          });
          const from = firstFrom(e.from);
          headers.push({
            emailId: id,
            fromName: from.name,
            fromAddress: from.email,
            subject: text(e.subject).trim(),
            seen: keywords.$seen === true,
            inInbox: mailboxRoles.includes("inbox"),
          });
        }
        if (seen.length === 0) return;
        if (rows.length > 0) {
          writer.upsert(user.id, rows);
          changed.push(...rows.map((r) => r.emailId));
          changedHeaders.push(...headers);
        }
        cursor = advance(cursor, seen);
        saveCursor(user.id, cursor, now);
        if (page.ids.length < PAGE) return;
      }
    } finally {
      // Runs after a partial pass too: what is indexed is announced.
      await subscribers.publish(
        { userId: user.id, emailIds: changed, headers: changedHeaders },
        log,
      );
    }
  }

  const inFlight = new Set<number>();
  const lastOk = new Map<number, number>();
  let closed = false;
  let failingLane: Promise<void> = Promise.resolve();

  /** One user's pass under its deadline; a failure only backs that user off. */
  async function pollOne(user: ActiveUser, now: Date): Promise<void> {
    const deadlineMs = deps.pollDeadlineMs ?? POLL_DEADLINE_MS;
    try {
      let expired = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new FeedDeadlineError());
        }, deadlineMs);
      });
      try {
        await Promise.race([
          pollUser(user, now, () => expired || closed),
          deadline,
        ]);
      } finally {
        clearTimeout(timer);
      }
      backoff.delete(user.id);
      lastOk.set(user.id, now.getTime());
    } catch (error) {
      const failures = (backoff.get(user.id)?.failures ?? 0) + 1;
      const delay = Math.min(
        BACKOFF_BASE_MS * 2 ** (failures - 1),
        BACKOFF_MAX_MS,
      );
      backoff.set(user.id, { failures, nextAt: now.getTime() + delay });
      const kind = error instanceof Error ? error.name : "Error";
      log?.warn(
        `feed: poll failed for user ${user.id} (${kind}), retry in ${delay / 1000}s`,
      );
    } finally {
      inFlight.delete(user.id);
    }
  }

  return {
    async close() {
      closed = true;
      await failingLane;
    },
    async run(now) {
      if (closed) return;
      const active = activeUsers(now);
      const activeIds = new Set(active.map((u) => u.id));
      for (const id of backoff.keys()) {
        if (!activeIds.has(id)) backoff.delete(id);
      }
      const users = active.filter(
        (u) => (backoff.get(u.id)?.nextAt ?? 0) <= now.getTime(),
      );
      const due = users.filter((u) => !inFlight.has(u.id));
      // Healthy users first, least recently served first; users that failed
      // before go to a best-effort lane (one slot, never awaited by the tick),
      // so a hanging account cannot delay a healthy one. Total slots stay
      // at CONCURRENCY.
      const healthy = due
        .filter((u) => !backoff.has(u.id))
        .sort((a, b) => (lastOk.get(a.id) ?? 0) - (lastOk.get(b.id) ?? 0));
      const failing = due.filter((u) => backoff.has(u.id));
      const lane = (queue: ActiveUser[]) => async () => {
        while (!closed && queue.length > 0) await pollOne(queue.shift()!, now);
      };
      if (failing.length > 0) {
        for (const u of failing) inFlight.add(u.id);
        failingLane = Promise.all([failingLane, lane(failing)()]).then(
          () => undefined,
        );
      }
      const slots = failing.length > 0 ? CONCURRENCY - 1 : CONCURRENCY;
      for (const u of healthy) inFlight.add(u.id);
      await Promise.all(
        Array.from({ length: Math.min(slots, healthy.length) }, lane(healthy)),
      );
    },
  };
}
