// Invitation intake as a consumer of the shared mail feed (INT-3 moved onto the
// feed by HUB-11, D-H4). The feed worker (mail/feed) already reads each active
// user's mailbox once per tick and calls this subscriber after its index
// upsert; there is no cursor and no JMAP query of our own here.
//
// The subscriber only QUEUES the ids of messages that reached the Inbox (no
// network, no body, headers other than the id and the Inbox flag are ignored
// and never logged). `processPending`, run on the intake scheduler, hands each
// queued message to `scanMessage` one at a time per user, oldest first. A
// message that fails stays at the head of its user's queue and is retried on
// the next pass; after five failed passes it is recorded as failed in
// `intake_log` and skipped, so one bad message never blocks the inbox. The
// queue is in memory: a restart drops what was waiting for a retry (a message
// is never handled twice anyway, `intake_log` is unique per user and message).
//
// The switch and the account state are read from the database on every batch
// and on every pass, never taken from the batch: a user with the switch off
// (or disabled) gets nothing queued, and what was queued is dropped. Switching
// on again therefore never backfills mail that arrived while it was off.
//
// One user failing never stops the others.

import type { FeedSubscriber } from "../mail/feed/feedSubscribers.ts";
import {
  record,
  scanMessage,
  type IntakeUser,
  type ScanDeps,
} from "./invitationScanner.ts";

/** Name of the subscriber in the feed's registry and in its log lines. */
export const INVITATION_FEED_SUBSCRIBER = "intake-invitations";
/** How often the intake scheduler hands queued messages to the scanner. */
export const INVITATION_PASS_INTERVAL_MS = 30_000;
/** A message that fails this many passes in a row is recorded as failed. */
export const MAX_ATTEMPTS = 5;
const CONCURRENCY = 4;
/** At most this many messages per user per pass; the rest waits for the next one. */
const MAX_PER_PASS = 100;
/** Bound of one user's queue (a user back after a long absence). */
const MAX_PENDING = 500;

type Pending = { id: string; attempts: number };
type UserRow = { id: number; stalwart_account_id: string; email: string };

export type FeedInvitationDeps = ScanDeps & {
  log?: { warn: (msg: string) => void };
  /** The per-message handler; tests replace it. */
  scan?: typeof scanMessage;
};

export type FeedInvitation = {
  /** Register on the feed's subscriber registry. Never throws, never waits on the network. */
  subscriber: FeedSubscriber;
  /** One pass over every user with queued messages. Never rejects. */
  processPending(): Promise<void>;
};

export function createFeedInvitation(deps: FeedInvitationDeps): FeedInvitation {
  const { db, log } = deps;
  const scan = deps.scan ?? scanMessage;
  const pending = new Map<number, Pending[]>();
  const eligible = db.prepare(
    `select u.id, u.stalwart_account_id, u.email
     from users u
     left join intake_prefs p on p.user_id = u.id
     where u.id = ?
       and u.disabled_at is null
       and coalesce(p.auto_invitations, 1) = 1`,
  );

  const queueOf = (userId: number): Pending[] => pending.get(userId) ?? [];
  const store = (userId: number, queue: Pending[]): void => {
    if (queue.length === 0) pending.delete(userId);
    else pending.set(userId, queue);
  };
  const userOf = (userId: number): IntakeUser | undefined => {
    const row = eligible.get(userId) as UserRow | undefined;
    return (
      row && {
        id: row.id,
        accountId: row.stalwart_account_id,
        email: row.email,
      }
    );
  };

  const subscriber: FeedSubscriber = (batch) => {
    if (!userOf(batch.userId)) {
      pending.delete(batch.userId);
      return;
    }
    const queued = queueOf(batch.userId);
    const known = new Set(queued.map((p) => p.id));
    const fresh = [
      ...new Set(
        (batch.headers ?? []).filter((h) => h.inInbox).map((h) => h.emailId),
      ),
    ].filter((id) => !known.has(id));
    const room = Math.max(MAX_PENDING - queued.length, 0);
    if (fresh.length > room) {
      log?.warn(
        `intake: invitation queue full for user ${batch.userId}, ${fresh.length - room} message(s) skipped`,
      );
    }
    store(batch.userId, [
      ...queued,
      ...fresh.slice(0, room).map((id) => ({ id, attempts: 0 })),
    ]);
  };

  async function drain(userId: number): Promise<void> {
    const user = userOf(userId);
    if (!user) {
      pending.delete(userId);
      return;
    }
    try {
      for (let done = 0; done < MAX_PER_PASS; done++) {
        const head = queueOf(userId)[0];
        if (!head) return;
        try {
          await scan(deps, user, head.id);
        } catch (error) {
          const name = error instanceof Error ? error.name : "Error";
          const attempts = head.attempts + 1;
          if (attempts < MAX_ATTEMPTS) {
            store(userId, [{ ...head, attempts }, ...queueOf(userId).slice(1)]);
            log?.warn(
              `intake: invitation scan failed for user ${userId} (${name})`,
            );
            return;
          }
          record(db, user, head.id, { action: "failed", reason: name });
        }
        // The subscriber only appends, so the head is still at index 0.
        store(userId, queueOf(userId).slice(1));
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      log?.warn(`intake: invitation pass failed for user ${userId} (${name})`);
    }
  }

  return {
    subscriber,
    async processPending() {
      const ids = [...pending.keys()];
      let next = 0;
      const worker = async () => {
        while (next < ids.length) await drain(ids[next++]!);
      };
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, ids.length) }, worker),
      );
    },
  };
}
