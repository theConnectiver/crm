// Overdue-task digest (PUSH-5, PRD 14, N4): one push per user per day, from
// 08:00 Europe/Paris, only for tasks the user owns that are not done and past
// due. The day is recorded in push_sent even when nothing is overdue, so the
// digest is decided once per day (a task that becomes overdue at 10:00 waits
// for tomorrow). A pass after 08:00 (for instance after a restart) still sends.

import { claim, eligibleUsers, release } from "./shared.ts";
import { PARIS, zonedDay, zonedParts, zonedToUtc } from "./time.ts";
import type { PushTrigger, TriggerDeps } from "./types.ts";

export const DIGEST_HOUR_PARIS = 8;
export const DIGEST_INTERVAL_MS = 60_000;

/** UTC instant of 00:00 Paris on the Paris day of `now` (the app's startOfToday). */
export function startOfParisToday(now: Date): string {
  const midnight = zonedToUtc(`${zonedDay(now, PARIS)}T00:00:00`, PARIS);
  if (!midnight) throw new Error("push: cannot resolve Paris midnight");
  return midnight.toISOString();
}

const label = (n: number) =>
  n === 1 ? "Vous avez 1 tâche en retard." : `Vous avez ${n} tâches en retard.`;

export function createOverdueTrigger(deps: TriggerDeps): PushTrigger {
  const { db, sender, log } = deps;
  const count = db.prepare(
    `select count(*) as n from tasks
     where owner_id = ? and done_date is null and due_date is not null
       and due_date < ?`,
  );
  return {
    name: "tasks-overdue",
    intervalMs: DIGEST_INTERVAL_MS,
    async run(now) {
      if (zonedParts(now, PARIS).hour < DIGEST_HOUR_PARIS) return;
      const key = `overdue:${zonedDay(now, PARIS)}`;
      for (const user of eligibleUsers(db, "overdue")) {
        try {
          if (!claim(db, user.id, key, now)) continue;
          const { n } = count.get(user.id, startOfParisToday(now)) as {
            n: number;
          };
          if (n === 0) continue; // day recorded, nothing to say
          let sent = 0;
          try {
            sent = (
              await sender.sendToUser(
                user.id,
                {
                  title: "Tâches en retard",
                  body: label(n),
                  url: "/tasks",
                  tag: "overdue-digest",
                },
                { ttl: 86_400, topic: "overdue" },
              )
            ).sent;
          } finally {
            if (sent === 0) release(db, user.id, key);
          }
        } catch (error) {
          log?.warn(
            `push: overdue digest failed for user ${user.id}: ${(error as Error).message}`,
          );
        }
      }
    },
  };
}
