// Appointment detection as a consumer of the shared mail feed (HUB-12, D-H5).
// Same shape as the invitation consumer (feedInvitation.ts): the subscriber
// only QUEUES the ids of messages that reached the Inbox (no network, no body,
// no other header), and `processPending`, run on the intake scheduler, hands
// each queued message to `detectMessage` one at a time per user, oldest first.
// A failing message stays at the head of its user's queue and is retried on
// the next pass; after MAX_ATTEMPTS failed passes it is recorded as failed and
// skipped. The queue is in memory; `intake_log` is unique per user and
// message, so a message is never handled twice.
//
// Unlike the invitation consumer, the per-user switch is NOT read here: a user
// with the switch off still gets suggestions. `detectMessage` reads the switch
// when it is about to insert. A disabled user gets nothing queued.
//
// One user failing never stops the others. Work is bounded: at most
// MAX_PER_PASS messages per user per pass and MAX_PENDING queued per user.

import type { FeedSubscriber } from "../mail/feed/feedSubscribers.ts";
import {
  detectMessage,
  recordMessage,
  type AutoInsertDeps,
} from "./autoInsert.ts";
import { MAX_ATTEMPTS } from "./feedInvitation.ts";
import type { IntakeUser } from "./invitationScanner.ts";

/** Name of the subscriber in the feed's registry and in its log lines. */
export const DETECTION_FEED_SUBSCRIBER = "intake-appointments";
/** How often the intake scheduler hands queued messages to the detector. */
export const DETECTION_PASS_INTERVAL_MS = 30_000;
const CONCURRENCY = 4;
/** At most this many messages per user per pass; the rest waits for the next one. */
export const MAX_PER_PASS = 100;
/** Bound of one user's queue (a user back after a long absence). */
export const MAX_PENDING = 500;

type Pending = { id: string; attempts: number };
type UserRow = { id: number; stalwart_account_id: string; email: string };

export type FeedDetectionDeps = AutoInsertDeps & {
  log?: { warn: (msg: string) => void };
  /** The per-message handler; tests replace it. */
  scan?: typeof detectMessage;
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
  const pending = new Map<number, Pending[]>();
  const eligible = db.prepare(
    "select id, stalwart_account_id, email from users where id = ? and disabled_at is null",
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
        `intake: appointment queue full for user ${batch.userId}, ${fresh.length - room} message(s) skipped`,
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
              `intake: appointment scan failed for user ${userId} (${name})`,
            );
            return;
          }
          recordMessage(db, user, head.id, { action: "failed", reason: name });
        }
        // The subscriber only appends, so the head is still at index 0.
        store(userId, queueOf(userId).slice(1));
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      log?.warn(`intake: appointment pass failed for user ${userId} (${name})`);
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
