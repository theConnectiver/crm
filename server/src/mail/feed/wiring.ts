import type { Db } from "../../db/open.ts";
import type { PushScheduler } from "../../push/scheduler.ts";
import {
  stalwartAdminGeneration,
  stalwartAs,
  type StalwartAdminClient,
} from "../../stalwart/admin/index.ts";
import { mailIndexerActor } from "../index/authorizeMailIndexer.ts";
import { createFeedScheduler } from "./feedScheduler.ts";
import {
  createFeedSubscribers,
  type FeedSubscribers,
} from "./feedSubscribers.ts";
import { createFeedWorker } from "./feedWorker.ts";

/** Feed calls never retry and give up fast: a slow account is retried next tick. */
const FEED_CALL_POLICY = { timeoutMs: 5_000, maxRetries: 0 } as const;

export type MailFeedDeps = {
  db: Db;
  now?: () => number;
  log?: { warn: (msg: string) => void };
};

export type MailFeed = {
  /** The scheduler: the server entry starts it, tests drive it with `tick()`. */
  scheduler: PushScheduler;
  /** Where the other consumers register (HUB-10, HUB-11, HUB-12, HUB-13). */
  subscribers: FeedSubscribers;
};

/** Builds the feed worker with its scheduler and subscriber registry. */
export function buildMailFeed(deps: MailFeedDeps): MailFeed {
  const actor = mailIndexerActor();
  const subscribers = createFeedSubscribers();
  // One bounded client (its JMAP session is cached per instance), rebuilt only
  // when the admin configuration is replaced.
  let cached: { generation: number; client: StalwartAdminClient } | undefined;
  const admin = (): StalwartAdminClient => {
    const generation = stalwartAdminGeneration();
    if (!cached || cached.generation !== generation) {
      cached = { generation, client: stalwartAs(actor, FEED_CALL_POLICY) };
    }
    return cached.client;
  };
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
  return {
    scheduler: {
      ...scheduler,
      // Stop the ticks, then drain the failing-user lane before the db closes.
      stop: async () => {
        await scheduler.stop();
        await worker.close();
      },
    },
    subscribers,
  };
}
