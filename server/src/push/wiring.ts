import type { Db } from "../db/open.ts";
import { createPushScheduler, type PushScheduler } from "./scheduler.ts";
import type { PushSender } from "./sender.ts";
import { createCalendarReader } from "./calendarReader.ts";
import {
  createInvitationTrigger,
  createReminderTrigger,
} from "./triggers/calendar.ts";
import {
  createMailPushSubscriber,
  MAIL_PUSH_SUBSCRIBER,
} from "./triggers/mail.ts";
import type { FeedSubscribers } from "../mail/feed/feedSubscribers.ts";
import { createOverdueTrigger } from "./triggers/tasks.ts";

export type PushSchedulerDeps = {
  db: Db;
  sender: PushSender;
  now?: () => number;
  log?: { warn: (msg: string) => void };
};

/**
 * Builds the Web Push scheduler with its triggers. The poller's administration
 * client stays inside push/: only the scheduler (start/stop/tick) leaves.
 */
export function buildPushScheduler(deps: PushSchedulerDeps): PushScheduler {
  const { db, sender, now, log } = deps;
  const calendar = createCalendarReader();
  return createPushScheduler({
    now,
    log,
    triggers: [
      createInvitationTrigger({ db, sender, calendar, log }),
      createReminderTrigger({ db, sender, calendar, log }),
      createOverdueTrigger({ db, sender, log }),
    ],
  });
}

/**
 * Registers the mail push on the mail feed (HUB-10). Returns the unsubscribe.
 * Replaces the old 60 s JMAP-polling trigger: no JMAP call, no own cursor.
 */
export function subscribeMailPush(deps: {
  db: Db;
  sender: PushSender;
  subscribers: FeedSubscribers;
}): () => void {
  return deps.subscribers.subscribe(
    MAIL_PUSH_SUBSCRIBER,
    createMailPushSubscriber({ db: deps.db, sender: deps.sender }),
  );
}
