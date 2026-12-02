// Shared shapes of the push triggers (PUSH-5). The scheduler (PUSH-4) only
// needs `PushTrigger`; db, JMAP reader, sender and log are injected.

import type { CalendarEvent } from "../../calendar/jmap.ts";
import type { Db } from "../../db/open.ts";
import type { PushSender } from "../sender.ts";

export type PushTrigger = {
  name: string;
  intervalMs: number;
  /** One pass at `now`; never rejects for a single user's failure. */
  run(now: Date): Promise<void>;
};

/** Reads events of one Stalwart account that end after `after` and start before `before`. */
export type CalendarReader = {
  listEvents(
    accountId: string,
    window: { after: string; before: string },
  ): Promise<CalendarEvent[]>;
};

export type TriggerLog = { warn: (msg: string) => void };

export type TriggerDeps = {
  db: Db;
  sender: Pick<PushSender, "sendToUser">;
  log?: TriggerLog;
};

export type CalendarTriggerDeps = TriggerDeps & { calendar: CalendarReader };
