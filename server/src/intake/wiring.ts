import { authorizeIntakeScanner } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import type { FeedSubscribers } from "../mail/feed/feedSubscribers.ts";
import { createPushScheduler, type PushScheduler } from "../push/scheduler.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import {
  createFeedDetection,
  DETECTION_FEED_SUBSCRIBER,
  DETECTION_PASS_INTERVAL_MS,
} from "./feedDetection.ts";
import {
  createFeedInvitation,
  INVITATION_FEED_SUBSCRIBER,
  INVITATION_PASS_INTERVAL_MS,
} from "./feedInvitation.ts";

/** What the intake needs from the shared mail feed (HUB-3). */
export type IntakeFeed = {
  subscribers: FeedSubscribers;
  /** One feed worker pass, now. */
  tick(): Promise<void>;
  /** Forget the feed worker's per-user error backoff. */
  resetBackoff(): void;
};

export type IntakeSchedulerDeps = {
  db: Db;
  authservId: string | null;
  now?: () => number;
  log?: { warn: (msg: string) => void };
  feed: IntakeFeed;
};

/**
 * The intake scheduler (INT-3, moved onto the shared feed by HUB-11). It
 * registers the invitation consumer on the mail feed and runs one trigger on
 * the push scheduler's loop (interval, no overlap, one failing trigger never
 * stops the others) that hands the queued messages to the scanner. The
 * administration client of the scanner stays in intake/.
 *
 * `tick()` is "one full pass of the pipeline": one feed worker pass (error
 * backoff forgotten) and then the intake pass. Production never calls it
 * (the server entry starts the feed and this scheduler separately); the
 * INT-3 acceptance tests and manual runs use it to drive both at once.
 */
export function buildIntakeScheduler(deps: IntakeSchedulerDeps): PushScheduler {
  const { db, authservId, now, log, feed } = deps;
  const invitations = createFeedInvitation({
    db,
    authservId,
    log,
    admin: () => stalwartAs(authorizeIntakeScanner()),
  });
  const unsubscribeInvitations = feed.subscribers.subscribe(
    INVITATION_FEED_SUBSCRIBER,
    invitations.subscriber,
  );
  // HUB-12 (D-H5): appointments detected in the text of the same messages.
  const appointments = createFeedDetection({
    db,
    authservId,
    log,
    now: now ?? Date.now,
    admin: () => stalwartAs(authorizeIntakeScanner()),
  });
  const unsubscribeAppointments = feed.subscribers.subscribe(
    DETECTION_FEED_SUBSCRIBER,
    appointments.subscriber,
  );
  const scheduler = createPushScheduler({
    now,
    log: log && { warn: (m) => log.warn(m.replace(/^push:/, "intake:")) },
    triggers: [
      {
        name: "intake-invitations",
        intervalMs: INVITATION_PASS_INTERVAL_MS,
        run: () => invitations.processPending(),
      },
      {
        name: "intake-appointments",
        intervalMs: DETECTION_PASS_INTERVAL_MS,
        run: () => appointments.processPending(),
      },
    ],
  });
  return {
    ...scheduler,
    async tick(name) {
      if (!name) {
        feed.resetBackoff();
        await feed.tick();
      }
      await scheduler.tick(name);
    },
    async stop() {
      unsubscribeInvitations();
      unsubscribeAppointments();
      await scheduler.stop();
    },
  };
}
