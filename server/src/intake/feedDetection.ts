// Appointment detection as a consumer of the shared mail feed (HUB-12, D-H5).
// Same shape as the invitation consumer (feedInvitation.ts): the subscriber
// only QUEUES the ids of messages that reached the Inbox (no network, no body,
// no other header), and `processPending`, run on the intake scheduler, hands
// each queued message to `detectMessage` one at a time per user, oldest first.
// A failing message is retried at the head of its user's queue and holds the
// later messages of that user for up to MAX_ATTEMPTS-1 passes; on the
// MAX_ATTEMPTS-th failure it is recorded as failed and removed from the queue,
// and the later messages resume. The queue is durable (HUB-11b, table `intake_pending`): a restart
// resumes where the last process stopped and a burst of any size is worked off
// MAX_PER_PASS messages per user per pass. `intake_log` is unique per user and
// message, so a message is never handled twice.
//
// Unlike the invitation consumer, the per-user switch is NOT read here: a user
// with the switch off still gets suggestions. `detectMessage` reads the switch
// when it is about to insert. A disabled user gets nothing queued.
//
// One user failing never stops the others.

import type { FeedSubscriber } from "../mail/feed/feedSubscribers.ts";
import {
  detectMessage,
  recordMessage,
  type AutoInsertDeps,
} from "./autoInsert.ts";
import { MAX_ATTEMPTS } from "./feedInvitation.ts";
import type { IntakeUser } from "./invitationScanner.ts";
import {
  createPendingQueue,
  MAX_PENDING,
  MAX_PER_PASS,
} from "./pendingQueue.ts";

export { MAX_PENDING, MAX_PER_PASS };

/** Name of the subscriber in the feed's registry and in its log lines. */
export const DETECTION_FEED_SUBSCRIBER = "intake-appointments";
/** How often the intake scheduler hands queued messages to the detector. */
export const DETECTION_PASS_INTERVAL_MS = 30_000;
const CONCURRENCY = 4;

type UserRow = { id: number; stalwart_account_id: string; email: string };

export type FeedDetectionDeps = AutoInsertDeps & {
  log?: { warn: (msg: string) => void };
  /** The per-message handler; tests replace it. */
  scan?: typeof detectMessage;
  /** Queue bound per user; tests lower it. Production uses MAX_PENDING. */
  maxPending?: number;
};

export type FeedDetection = {
  /** Register on the feed's subscriber registry. Never throws, never waits on the network. */
  subscriber: FeedSubscriber;
  /** One pass over every user with queued messages. Never rejects. */
  processPending(): Promise<void>;
};

export function createFeedDetection(deps: FeedDetectionDeps): FeedDetection {
  const { db, log } = deps;
  const scan = deps.scan ?? detectMessage;
  const queue = createPendingQueue(db, "suggestion", {
    maxPending: deps.maxPending,
  });
  const eligible = db.prepare(
    "select id, stalwart_account_id, email from users where id = ? and disabled_at is null",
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
        `intake: appointment queue full for user ${batch.userId}, ${skipped} message(s) skipped`,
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
              `intake: appointment scan failed for user ${userId} (${name})`,
            );
            return;
          }
          recordMessage(db, user, head.id, { action: "failed", reason: name });
        }
        queue.remove(userId, head.seq);
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      log?.warn(`intake: appointment pass failed for user ${userId} (${name})`);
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
