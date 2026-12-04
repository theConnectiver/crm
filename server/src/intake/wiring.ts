import { authorizeIntakeScanner } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { createPushScheduler, type PushScheduler } from "../push/scheduler.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { createInvitationTrigger } from "./invitationTrigger.ts";

export type IntakeSchedulerDeps = {
  db: Db;
  authservId: string | null;
  now?: () => number;
  log?: { warn: (msg: string) => void };
};

/**
 * The intake scheduler (INT-3). It reuses the push scheduler's loop (interval,
 * no overlap, one failing trigger never stops the others); the administration
 * client of the scanner stays in intake/.
 */
export function buildIntakeScheduler(deps: IntakeSchedulerDeps): PushScheduler {
  const { db, authservId, now, log } = deps;
  return createPushScheduler({
    now,
    log: log && { warn: (m) => log.warn(m.replace(/^push:/, "intake:")) },
    triggers: [
      createInvitationTrigger({
        db,
        authservId,
        log,
        admin: () => stalwartAs(authorizeIntakeScanner()),
      }),
    ],
  });
}
