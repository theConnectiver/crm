import {
  createPushScheduler,
  type PushScheduler,
} from "../../push/scheduler.ts";
import { FEED_TICK_MS, type FeedWorker } from "./feedWorker.ts";

export type FeedSchedulerDeps = {
  worker: FeedWorker;
  now?: () => number;
  log?: { warn: (msg: string) => void };
};

/** The feed worker on the push scheduler's loop (interval, no overlap, injectable clock). */
export function createFeedScheduler(deps: FeedSchedulerDeps): PushScheduler {
  const { worker, now, log } = deps;
  return createPushScheduler({
    now,
    log: log && { warn: (m) => log.warn(m.replace(/^push:/, "feed:")) },
    triggers: [
      {
        name: "mail-feed",
        intervalMs: FEED_TICK_MS,
        run: (at) => worker.run(at),
      },
    ],
  });
}
