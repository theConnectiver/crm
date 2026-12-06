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
import { directionOf, loadRoles, placeOf, unreadOf } from "./indexHeaders.ts";
import type { UserLock } from "./userLock.ts";

// Reconcile of the private mail index (HUB-4, D-H8; read state HUB-3c): every
// 5 minutes, the rows of the last 30 days are checked against the mailbox. A
// message that is gone, or only in trash, junk or drafts, loses its row; a
// message moved to another folder gets its new role and direction; the unread
// flag follows the `$seen` keyword (inbound only), which also catches up the
// users whose backfill finished before the flag existed. Only ids, folders and
// keywords are read (`Email/get` with three properties), never a body.
// Messages missing from the index are the feed's job (HUB-3), not this one's.

export const RECONCILE_EVERY_MS = 5 * 60_000;
export const RECONCILE_WINDOW_MS = 30 * 24 * 3600_000;
/** The newest rows checked in one pass (100 requests at 200 ids). */
export const MAX_RECONCILE_ROWS = 20_000;
/** No new user is started once a tick has run this long (the next tick goes on). */
export const RECONCILE_TICK_BUDGET_MS = 4 * 60_000;

const VERIFY_PROPERTIES = ["id", "mailboxIds", "keywords"];

export type ReconcileDeps = {
  db: Db;
  admin: () => StalwartAdminClient;
  clock?: Clock;
  throttle?: Throttle;
  log?: FeedLog;
  /** Polled between pages and users; true makes the run return, nothing applied. */
  shouldStop?: () => boolean;
  /** Shared with the backfill: a user it is working on is skipped this tick. */
  lock?: UserLock;
  tickBudgetMs?: number;
};

export type ReconcileResult = {
  checked: number;
  dropped: number;
  fixed: number;
  /** Rows whose unread flag changed. */
  refreshed: number;
};

const NOTHING: ReconcileResult = {
  checked: 0,
  dropped: 0,
  fixed: 0,
  refreshed: 0,
};

export function createReconcile(deps: ReconcileDeps) {
  const clock = deps.clock ?? realClock;
  const throttle = deps.throttle ?? createThrottle(clock);
  const budgetMs = deps.tickBudgetMs ?? RECONCILE_TICK_BUDGET_MS;
  const scope = mailScope(deps.db);
  /** Users after this id go first on the next tick, so none is starved. */
  let resumeAfter = 0;

  async function runLocked({
    userId,
    accountId,
  }: FeedUser): Promise<ReconcileResult> {
    const since = Math.floor((clock.now() - RECONCILE_WINDOW_MS) / 1000) * 1000;
    // Snapshot first, before any await: a row the feed writes while we verify
    // is not in it, so it can never be dropped by mistake.
    const rows = scope.listSince(userId, since, MAX_RECONCILE_ROWS);
    if (rows.length === 0) return NOTHING;
    const admin = throttledAdmin(deps.admin(), throttle);
    const roles = await loadRoles(admin, accountId);

    const drop: string[] = [];
    const fix: { emailId: string; role: string | null }[] = [];
    const nowUnread: string[] = [];
    const nowRead: string[] = [];
    for (let i = 0; i < rows.length; i += MAX_PAGE) {
      if (deps.shouldStop?.()) return NOTHING;
      const batch = rows.slice(i, i + MAX_PAGE);
      const found = new Map<
        string,
        { mailboxIds: unknown; keywords: unknown }
      >();
      const list = await getEmails(
        admin,
        accountId,
        batch.map((r) => r.emailId),
        VERIFY_PROPERTIES,
      );
      for (const e of list) {
        if (typeof e.id === "string") {
          found.set(e.id, { mailboxIds: e.mailboxIds, keywords: e.keywords });
        }
      }
      for (const row of batch) {
        const hit = found.get(row.emailId);
        const place = hit ? placeOf(hit.mailboxIds, roles) : null;
        if (hit === undefined || place === null) {
          drop.push(row.emailId);
          continue;
        }
        if (place.role !== row.mailboxRole) {
          fix.push({ emailId: row.emailId, role: place.role });
        }
        const unread = unreadOf(hit.keywords, directionOf(place.role));
        if (unread !== row.unread) {
          (unread ? nowUnread : nowRead).push(row.emailId);
        }
      }
    }
    // Every batch answered: only now is the index changed (a failure above leaves it as it was).
    scope.deleteMessages(userId, drop);
    for (const f of fix) {
      scope.setRole(userId, f.emailId, f.role, directionOf(f.role));
    }
    scope.setUnread(userId, nowUnread, true);
    scope.setUnread(userId, nowRead, false);
    return {
      checked: rows.length,
      dropped: drop.length,
      fixed: fix.length,
      refreshed: nowUnread.length + nowRead.length,
    };
  }

  async function run(user: FeedUser): Promise<ReconcileResult> {
    if (!deps.lock) return runLocked(user);
    const result = await deps.lock.tryRun(user.userId, () => runLocked(user));
    return result ?? NOTHING;
  }

  /** One user failing never stops the others; a tick is bounded in time. */
  async function runAll(users: readonly FeedUser[]): Promise<void> {
    const startedAt = clock.now();
    const ordered = [
      ...users.filter((u) => u.userId > resumeAfter),
      ...users.filter((u) => u.userId <= resumeAfter),
    ];
    for (const user of ordered) {
      if (deps.shouldStop?.() || clock.now() - startedAt >= budgetMs) return;
      try {
        await run(user);
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        deps.log?.warn(`mail-reconcile: user ${user.userId} failed (${name})`);
      }
      resumeAfter = user.userId;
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
