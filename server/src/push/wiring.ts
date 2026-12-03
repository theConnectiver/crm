import type { Db } from "../db/open.ts";
import { createPushScheduler, type PushScheduler } from "./scheduler.ts";
import { pushPollerAdmin } from "./poller.ts";
import type { PushSender } from "./sender.ts";
import { createCalendarReader } from "./calendarReader.ts";
import {
  createInvitationTrigger,
  createReminderTrigger,
} from "./triggers/calendar.ts";
import { createMailTrigger } from "./triggers/mail.ts";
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
      createMailTrigger({ db, sender, admin: pushPollerAdmin, log }),
      createInvitationTrigger({ db, sender, calendar, log }),
      createReminderTrigger({ db, sender, calendar, log }),
      createOverdueTrigger({ db, sender, log }),
    ],
  });
}
