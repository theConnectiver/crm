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
// the next pass. A failing message is retried at the head and holds the later
// messages of that user for up to MAX_ATTEMPTS-1 passes; on the MAX_ATTEMPTS-th
// failure it is recorded as failed in `intake_log` and removed from the queue,
// and the later messages resume.
//
// The queue is durable (HUB-11b, table `intake_pending`): a restart resumes
// where the last process stopped, a burst of any size is worked off MAX_PER_PASS
// messages per user per pass, and a message is never handled twice (`intake_log`
// is unique per user and message, the queue is unique per user, consumer and
// message).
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
import { createPendingQueue, MAX_PER_PASS } from "./pendingQueue.ts";

/** Name of the subscriber in the feed's registry and in its log lines. */
export const INVITATION_FEED_SUBSCRIBER = "intake-invitations";
/** How often the intake scheduler hands queued messages to the scanner. */
export const INVITATION_PASS_INTERVAL_MS = 30_000;
/** A message that fails this many passes in a row is recorded as failed. */
export const MAX_ATTEMPTS = 5;
const CONCURRENCY = 4;

type UserRow = { id: number; stalwart_account_id: string; email: string };

export type FeedInvitationDeps = ScanDeps & {
  log?: { warn: (msg: string) => void };
  /** The per-message handler; tests replace it. */
  scan?: typeof scanMessage;
  /** Queue bound per user; tests lower it. Production uses MAX_PENDING. */
  maxPending?: number;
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
  const queue = createPendingQueue(db, "invitation", {
    maxPending: deps.maxPending,
  });
  const eligible = db.prepare(
    `select u.id, u.stalwart_account_id, u.email
     from users u
     left join intake_prefs p on p.user_id = u.id
     where u.id = ?
       and u.disabled_at is null
       and coalesce(p.auto_invitations, 1) = 1`,
  );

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
      queue.clear(batch.userId);
      return;
    }
    const fresh = [
      ...new Set(
        (batch.headers ?? []).filter((h) => h.inInbox).map((h) => h.emailId),
      ),
    ];
    const skipped = queue.add(batch.userId, fresh);
    if (skipped > 0) {
      log?.warn(
        `intake: invitation queue full for user ${batch.userId}, ${skipped} message(s) skipped`,
      );
    }
  };

  async function drain(userId: number): Promise<void> {
    const user = userOf(userId);
    if (!user) {
      queue.clear(userId);
      return;
    }
    try {
      for (let done = 0; done < MAX_PER_PASS; done++) {
        const head = queue.head(userId);
        if (!head) return;
        try {
          await scan(deps, user, head.id);
        } catch (error) {
          const name = error instanceof Error ? error.name : "Error";
          const attempts = head.attempts + 1;
          if (attempts < MAX_ATTEMPTS) {
            queue.retry(userId, head.seq, attempts);
            log?.warn(
              `intake: invitation scan failed for user ${userId} (${name})`,
            );
            return;
          }
          record(db, user, head.id, { action: "failed", reason: name });
        }
        queue.remove(userId, head.seq);
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      log?.warn(`intake: invitation pass failed for user ${userId} (${name})`);
    }
  }

  return {
    subscriber,
    async processPending() {
      const ids = queue.users();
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
