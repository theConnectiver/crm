// The durable intake queue shared by the two feed consumers (HUB-11b). One row
// per message handed over by the feed, in arrival order; the consumers read the
// head, retry it or remove it. Ids only, never a header or a body. This module
// names `intake_pending` only: the mail index tables stay behind mailScope.ts.

import type { Db } from "../db/open.ts";

export type PendingConsumer = "invitation" | "suggestion";

/** At most this many messages per user per pass; the rest waits for the next one. */
export const MAX_PER_PASS = 100;
/** Safety bound of one user's queue; a burst below it is never dropped. */
export const MAX_PENDING = 50_000;

export type PendingMessage = { seq: number; id: string; attempts: number };

export type PendingQueueOptions = {
  /** Queue bound; tests lower it. Production always uses the default. */
  maxPending?: number;
};

export function createPendingQueue(
  db: Db,
  consumer: PendingConsumer,
  options: PendingQueueOptions = {},
) {
  const bound = options.maxPending ?? MAX_PENDING;
  const known = db.prepare(
    "select 1 from intake_pending where user_id = ? and consumer = ? and message_id = ?",
  );
  const size = db.prepare(
    "select count(*) as n from intake_pending where user_id = ? and consumer = ?",
  );
  const insert = db.prepare(
    "insert into intake_pending (user_id, consumer, message_id) values (?, ?, ?)",
  );
  const first = db.prepare(
    `select seq, message_id, attempts from intake_pending
      where user_id = ? and consumer = ? order by seq limit 1`,
  );
  const setAttempts = db.prepare(
    "update intake_pending set attempts = ? where seq = ? and user_id = ?",
  );
  const drop = db.prepare(
    "delete from intake_pending where seq = ? and user_id = ?",
  );
  const dropUser = db.prepare(
    "delete from intake_pending where user_id = ? and consumer = ?",
  );
  const owners = db.prepare(
    "select distinct user_id from intake_pending where consumer = ? order by user_id",
  );

  return {
    /**
     * Queues the ids not already queued, in the given order. Returns how many
     * were left out because the user's queue is full (MAX_PENDING).
     */
    add(userId: number, ids: readonly string[]): number {
      return db.transaction(() => {
        const queued = (size.get(userId, consumer) as { n: number }).n;
        let room = Math.max(bound - queued, 0);
        let skipped = 0;
        for (const id of ids) {
          if (known.get(userId, consumer, id) !== undefined) continue;
          if (room === 0) {
            skipped += 1;
            continue;
          }
          insert.run(userId, consumer, id);
          room -= 1;
        }
        return skipped;
      })();
    },
    /** The oldest queued message of the user. */
    head(userId: number): PendingMessage | undefined {
      const row = first.get(userId, consumer) as
        { seq: number; message_id: string; attempts: number } | undefined;
      return (
        row && { seq: row.seq, id: row.message_id, attempts: row.attempts }
      );
    },
    /** Records a failed attempt; the message stays at the head. */
    retry(userId: number, seq: number, attempts: number): void {
      setAttempts.run(attempts, seq, userId);
    },
    /** The message is handled (or given up on). */
    remove(userId: number, seq: number): void {
      drop.run(seq, userId);
    },
    /** Forgets everything queued for the user. */
    clear(userId: number): void {
      dropUser.run(userId, consumer);
    },
    /** The users with something queued. */
    users(): number[] {
      return (owners.all(consumer) as { user_id: number }[]).map(
        (r) => r.user_id,
      );
    },
  };
}
