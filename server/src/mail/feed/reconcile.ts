import type { Db } from "../../db/open.ts";
import type { PushTrigger } from "../../push/triggers/types.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { mailScope } from "../index/mailScope.ts";
import { MAX_PAGE, getEmails } from "../jmap/email.ts";
import {
  createThrottle,
  realClock,
  throttledAdmin,
  type Clock,
  type FeedLog,
  type FeedUser,
  type Throttle,
} from "./backfill.ts";
import { directionOf, loadRoles, placeOf } from "./indexHeaders.ts";

// Reconcile of the private mail index (HUB-4, D-H8): every 5 minutes, the
// rows of the last 30 days are checked against the mailbox. A message that is
// gone, or only in trash, junk or drafts, loses its row; a message moved to
// another folder gets its new role and direction. Only ids and folders are
// read (`Email/get` with two properties), never a body. Messages missing from
// the index are the feed's job (HUB-3), not this one's.

export const RECONCILE_EVERY_MS = 5 * 60_000;
export const RECONCILE_WINDOW_MS = 30 * 24 * 3600_000;
/** The newest rows checked in one pass (100 requests at 200 ids). */
export const MAX_RECONCILE_ROWS = 20_000;

const VERIFY_PROPERTIES = ["id", "mailboxIds"];

export type ReconcileDeps = {
  db: Db;
  admin: () => StalwartAdminClient;
  clock?: Clock;
  throttle?: Throttle;
  log?: FeedLog;
};

export type ReconcileResult = {
  checked: number;
  dropped: number;
  fixed: number;
};

export function createReconcile(deps: ReconcileDeps) {
  const clock = deps.clock ?? realClock;
  const throttle = deps.throttle ?? createThrottle(clock);
  const scope = mailScope(deps.db);

  async function run({
    userId,
    accountId,
  }: FeedUser): Promise<ReconcileResult> {
    const since = Math.floor((clock.now() - RECONCILE_WINDOW_MS) / 1000) * 1000;
    // Snapshot first, before any await: a row the feed writes while we verify
    // is not in it, so it can never be dropped by mistake.
    const rows = scope.listSince(userId, since, MAX_RECONCILE_ROWS);
    if (rows.length === 0) return { checked: 0, dropped: 0, fixed: 0 };
    const admin = throttledAdmin(deps.admin(), throttle);
    const roles = await loadRoles(admin, accountId);

    const drop: string[] = [];
    const fix: { emailId: string; role: string | null }[] = [];
    for (let i = 0; i < rows.length; i += MAX_PAGE) {
      const batch = rows.slice(i, i + MAX_PAGE);
      const found = new Map<string, unknown>();
      const list = await getEmails(
        admin,
        accountId,
        batch.map((r) => r.emailId),
        VERIFY_PROPERTIES,
      );
      for (const e of list) {
        if (typeof e.id === "string") found.set(e.id, e.mailboxIds);
      }
      for (const row of batch) {
        const place = found.has(row.emailId)
          ? placeOf(found.get(row.emailId), roles)
          : null;
        if (place === null) drop.push(row.emailId);
        else if (place.role !== row.mailboxRole) {
          fix.push({ emailId: row.emailId, role: place.role });
        }
      }
    }
    // Every batch answered: only now is the index changed (a failure above leaves it as it was).
    scope.deleteMessages(userId, drop);
    for (const f of fix) {
      scope.setRole(userId, f.emailId, f.role, directionOf(f.role));
    }
    return { checked: rows.length, dropped: drop.length, fixed: fix.length };
  }

  /** One user failing never stops the others. */
  async function runAll(users: readonly FeedUser[]): Promise<void> {
    for (const user of users) {
      try {
        await run(user);
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        deps.log?.warn(`mail-reconcile: user ${user.userId} failed (${name})`);
      }
    }
  }

  return { run, runAll };
}

export type Reconcile = ReturnType<typeof createReconcile>;

/** The scheduler trigger: every 5 minutes, over the users `users()` returns. */
export function reconcileTrigger(
  reconcile: Pick<Reconcile, "runAll">,
  users: () => readonly FeedUser[],
): PushTrigger {
  return {
    name: "mail-reconcile",
    intervalMs: RECONCILE_EVERY_MS,
    run: () => reconcile.runAll(users()),
  };
}
