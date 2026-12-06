import type { Db } from "../../db/open.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { mailIndexerActor } from "../index/authorizeMailIndexer.ts";
import { createIndexWriter } from "../index/indexWriter.ts";
import { mailScope } from "../index/mailScope.ts";
import { MAX_PAGE, queryEmails } from "../jmap/email.ts";
import { fetchHeaders, loadRoles } from "./indexHeaders.ts";
import type { UserLock } from "./userLock.ts";

// Backfill of the private mail index (HUB-4, D-H4): the whole mailbox, newest
// first, 200 ids per page, headers only, at most one JMAP request per second.
// `backfill_pos` is the receivedAt (epoch ms, as text) of the oldest message
// of the last finished page, or "done". A killed run resumes from it.

export const BACKFILL_PAGE = MAX_PAGE;
export const MIN_REQUEST_GAP_MS = 1000;
export const BACKFILL_DONE = "done";

/** A CRM user and the Stalwart account whose mailbox is indexed. */
export type FeedUser = { userId: number; accountId: string };

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export type FeedLog = { warn: (msg: string) => void };

/** Resolves when a request may go out: never two within `gapMs`. */
export type Throttle = () => Promise<void>;

export function createThrottle(
  clock: Clock = realClock,
  gapMs = MIN_REQUEST_GAP_MS,
): Throttle {
  let next = Number.NEGATIVE_INFINITY;
  return async () => {
    const wait = next - clock.now();
    if (wait > 0) await clock.sleep(wait);
    next = clock.now() + gapMs;
  };
}

/** The same client, every JMAP call going through the throttle. */
export function throttledAdmin(
  admin: StalwartAdminClient,
  throttle: Throttle,
): StalwartAdminClient {
  return Object.freeze({
    ...admin,
    mail: async (
      method: string,
      args: Parameters<StalwartAdminClient["mail"]>[1],
    ) => {
      await throttle();
      return admin.mail(method, args);
    },
  });
}

export type BackfillDeps = {
  db: Db;
  actor: ReturnType<typeof mailIndexerActor>;
  admin: () => StalwartAdminClient;
  clock?: Clock;
  throttle?: Throttle;
  log?: FeedLog;
  /** Polled between pages and users; true makes the run return, position saved. */
  shouldStop?: () => boolean;
  /** Shared with the reconcile: a user it is working on is skipped this pass. */
  lock?: UserLock;
};

/** `indexed` counts rows written (a message seen on two pages counts twice). */
export type BackfillResult = {
  indexed: number;
  skipped: number;
  done: boolean;
};

export function createBackfill(deps: BackfillDeps) {
  const clock = deps.clock ?? realClock;
  const throttle = deps.throttle ?? createThrottle(clock);
  const writer = createIndexWriter(deps.db, deps.actor);
  const scope = mailScope(deps.db);

  /** Keep the feed's cursor, change only the backfill position. */
  const savePosition = (userId: number, position: string): void => {
    const { cursor } = scope.getState(userId);
    scope.setState(userId, { cursor, backfillPos: position }, clock.now());
  };

  async function run(user: FeedUser): Promise<BackfillResult> {
    if (!deps.lock) return runLocked(user);
    const result = await deps.lock.tryRun(user.userId, () => runLocked(user));
    return result ?? { indexed: 0, skipped: 0, done: false };
  }

  async function runLocked({
    userId,
    accountId,
  }: FeedUser): Promise<BackfillResult> {
    const { backfillPos } = scope.getState(userId);
    if (backfillPos === BACKFILL_DONE) {
      return { indexed: 0, skipped: 0, done: true };
    }
    const admin = throttledAdmin(deps.admin(), throttle);
    const roles = await loadRoles(admin, accountId);
    const resumeAt = backfillPos === null ? Number.NaN : Number(backfillPos);
    // `before` is exclusive: the second of the oldest message is read again, so
    // messages sharing it across a page boundary are not lost (writes are idempotent).
    let before: number | null = Number.isFinite(resumeAt)
      ? resumeAt + 1000
      : null;
    let indexed = 0;
    let skipped = 0;
    for (;;) {
      const page = await queryEmails(admin, accountId, {
        limit: BACKFILL_PAGE,
        ...(before === null ? {} : { before: new Date(before).toISOString() }),
      });
      if (page.ids.length === 0) break;
      const fetched = await fetchHeaders(admin, accountId, page.ids, roles);
      writer.upsert(userId, fetched.headers);
      indexed += fetched.headers.length;
      skipped += fetched.skipped;
      if (page.ids.length < BACKFILL_PAGE) break;
      if (fetched.oldest === null) {
        deps.log?.warn(
          `mail-backfill: user ${userId} page without a usable date, stopped`,
        );
        return { indexed, skipped, done: false };
      }
      let position = fetched.oldest;
      if (before !== null && position + 1000 >= before) {
        // A whole page inside one second: reading that second again would loop.
        deps.log?.warn(
          `mail-backfill: user ${userId} more than ${BACKFILL_PAGE} messages in the same second, the rest of that second is skipped`,
        );
        position -= 1000;
      }
      savePosition(userId, String(position));
      before = position + 1000;
      if (deps.shouldStop?.()) return { indexed, skipped, done: false };
    }
    savePosition(userId, BACKFILL_DONE);
    return { indexed, skipped, done: true };
  }

  /** One user failing never stops the others. */
  async function runAll(users: readonly FeedUser[]): Promise<void> {
    for (const user of users) {
      if (deps.shouldStop?.()) return;
      try {
        await run(user);
      } catch (error) {
        const name = error instanceof Error ? error.name : "Error";
        deps.log?.warn(`mail-backfill: user ${user.userId} failed (${name})`);
      }
    }
  }

  return { run, runAll };
}

export type Backfill = ReturnType<typeof createBackfill>;
