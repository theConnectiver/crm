import type { Db } from "../../db/open.ts";
import {
  createPushScheduler,
  type PushScheduler,
} from "../../push/scheduler.ts";
import {
  stalwartAs,
  type StalwartAdminClient,
} from "../../stalwart/admin/index.ts";
import { mailIndexerActor } from "../index/authorizeMailIndexer.ts";
import { createBackfill, createThrottle, type Clock } from "./backfill.ts";
import { createFeedScheduler } from "./feedScheduler.ts";
import {
  createFeedSubscribers,
  type FeedSubscribers,
} from "./feedSubscribers.ts";
import { enabledFeedUsers } from "./feedUsers.ts";
import { createFeedWorker } from "./feedWorker.ts";
import { createReconcile, reconcileTrigger } from "./reconcile.ts";
import { createUserLock } from "./userLock.ts";

/** Feed calls never retry and give up fast: a slow account is retried next tick. */
const FEED_CALL_POLICY = { timeoutMs: 5_000, maxRetries: 0 } as const;
/** The backfill looks for unfinished users this often (a finished user costs no JMAP call). */
export const BACKFILL_EVERY_MS = 60_000;

export type MailFeedDeps = {
  db: Db;
  now?: () => number;
  /** Clock of the backfill and reconcile throttle (tests pass a simulated one). */
  clock?: Clock;
  log?: { warn: (msg: string) => void };
};

export type MailFeed = {
  /**
   * Feed worker, backfill and reconcile: `start` and `stop` drive all three,
   * `tick()` runs the feed worker only. The server entry starts it, tests drive
   * it with `tick()`.
   */
  scheduler: PushScheduler;
  /** The backfill alone (HUB-4), for tests. */
  backfill: PushScheduler;
  /** The reconcile alone (HUB-4, HUB-3c), for tests. */
  reconcile: PushScheduler;
  /** Where the other consumers register (HUB-10, HUB-11, HUB-12, HUB-13). */
  subscribers: FeedSubscribers;
  /** Forgets the worker's per-user error backoff (tests and manual runs only). */
  resetBackoff: () => void;
};

/** Builds the feed worker, the backfill and the reconcile with their schedulers and the subscriber registry. */
export function buildMailFeed(deps: MailFeedDeps): MailFeed {
  const actor = mailIndexerActor();
  const subscribers = createFeedSubscribers();
  // stalwartAs reuses one bounded client (and its JMAP session) per policy.
  const admin = (): StalwartAdminClient => stalwartAs(actor, FEED_CALL_POLICY);
  const worker = createFeedWorker({
    db: deps.db,
    actor,
    admin,
    subscribers,
    log: deps.log,
  });
  const scheduler = createFeedScheduler({
    worker,
    now: deps.now,
    log: deps.log,
  });
  let stopped = false;
  // Backfill and reconcile share one throttle (1 JMAP request per second in
  // total) and one lock (never the same user at the same time).
  const throttle = createThrottle(deps.clock);
  const lock = createUserLock();
  const backfill = createBackfill({
    db: deps.db,
    actor,
    admin,
    clock: deps.clock,
    throttle,
    lock,
    log: deps.log,
    shouldStop: () => stopped,
  });
  const backfillScheduler = createPushScheduler({
    now: deps.now,
    log: deps.log,
    triggers: [
      {
        name: "mail-backfill",
        intervalMs: BACKFILL_EVERY_MS,
        run: () => backfill.runAll(enabledFeedUsers(deps.db)),
      },
    ],
  });
  const reconcile = createReconcile({
    db: deps.db,
    admin,
    clock: deps.clock,
    throttle,
    lock,
    log: deps.log,
    shouldStop: () => stopped,
  });
  const reconcileScheduler = createPushScheduler({
    now: deps.now,
    log: deps.log,
    triggers: [reconcileTrigger(reconcile, () => enabledFeedUsers(deps.db))],
  });
  return {
    scheduler: {
      ...scheduler,
      start: () => {
        scheduler.start();
        backfillScheduler.start();
        reconcileScheduler.start();
      },
      // Stop the ticks, end the backfill and the reconcile at their next page,
      // then drain the failing-user lane before the db closes.
      stop: async () => {
        stopped = true;
        await backfillScheduler.stop();
        await reconcileScheduler.stop();
        await scheduler.stop();
        await worker.close();
      },
    },
    backfill: backfillScheduler,
    reconcile: reconcileScheduler,
    subscribers,
    resetBackoff: () => worker.resetBackoff(),
  };
}
