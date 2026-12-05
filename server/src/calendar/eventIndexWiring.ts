import { authorizeCalendarIndexer } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { createPushScheduler, type PushScheduler } from "../push/scheduler.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import {
  createAppointmentSink,
  createEventIndexSync,
  createEventIndexWriter,
  POLL_INTERVAL_MS,
} from "./eventIndexSync.ts";

export type EventIndexDeps = {
  db: Db;
  now?: () => number;
  log?: { warn: (msg: string) => void };
};

/** The event index poll, on the push scheduler's loop (interval, no overlap). */
export function buildEventIndexScheduler(deps: EventIndexDeps): PushScheduler {
  const sync = createEventIndexSync({
    db: deps.db,
    now: deps.now,
    log: deps.log,
    actor: authorizeCalendarIndexer(),
    admin: () => stalwartAs(authorizeCalendarIndexer()),
  });
  return createPushScheduler({
    now: deps.now,
    log: deps.log && {
      warn: (m) => deps.log!.warn(m.replace(/^push:/, "event-index:")),
    },
    triggers: [
      {
        name: "event-index",
        intervalMs: POLL_INTERVAL_MS,
        run: () => sync.run(),
      },
    ],
  });
}

/** The feed from appointments: the organizer's index follows a save at once. */
export const buildAppointmentSink = (db: Db) =>
  createAppointmentSink(
    db,
    createEventIndexWriter(db, authorizeCalendarIndexer()),
  );
