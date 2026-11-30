import { BOOK_MIGRATION_LOCK, isLockHeld } from "../db/lock.ts";
import type { Db } from "../db/open.ts";
import type { ContactCard, JmapClient } from "./client.ts";
import { JmapCannotCalculateChangesError } from "./errors.ts";
import {
  applyCard,
  compareMirror,
  fetchAllCards,
  isClean,
  deletionsExceedThreshold,
  mirrorSize,
  removeContact,
  repairMirror,
  type DriftReport,
  type RepairResult,
} from "./reconcile.ts";
import { activeSharedBookId } from "./sharedBook.ts";

// Keeps `contact_refs` equal to Stalwart: a full import first, then an
// incremental pass over `ContactCard/changes` every `intervalMs`, and a full
// comparison every `reconcileEveryMs`. Stalwart down never stops the CRM: the
// pass fails, the state is remembered, and the next one tries again.

export const DEFAULT_INTERVAL_MS = 60_000;
export const DEFAULT_RECONCILE_EVERY_MS = 6 * 3_600_000;

export type MirrorLog = {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
};

export type MirrorOptions = {
  db: Db;
  client: JmapClient;
  /** Clock in ms, replaceable in tests. */
  now?: () => number;
  intervalMs?: number;
  reconcileEveryMs?: number;
  /** Calls `fn` every `ms` until the returned function is called. Replaceable in tests. */
  schedule?: (fn: () => void, ms: number) => () => void;
  log?: MirrorLog;
};

type StateRow = {
  state_token: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_full_sync_at: string | null;
  last_reconcile_at: string | null;
  consecutive_failures: number;
  last_error: string | null;
  deletions_held: number;
  last_drift_json: string | null;
};

export type SyncStatus = {
  stalwart: "up" | "down" | "unknown";
  polling: boolean;
  intervalSeconds: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastFullSyncAt: string | null;
  lastReconcileAt: string | null;
  consecutiveFailures: number;
  lastError: string | null;
  /** Removals kept back by the safety threshold until a forced repair. */
  deletionsHeld: number;
  hasStateToken: boolean;
  mirrorCount: number;
  drift: DriftReport | null;
};

export type Mirror = ReturnType<typeof createMirror>;

const defaultSchedule = (fn: () => void, ms: number) => {
  const timer = setInterval(fn, ms);
  timer.unref();
  return () => clearInterval(timer);
};

export function createMirror(options: MirrorOptions) {
  const { db, client, log } = options;
  const now = options.now ?? Date.now;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const reconcileEveryMs =
    options.reconcileEveryMs ?? DEFAULT_RECONCILE_EVERY_MS;
  const schedule = options.schedule ?? defaultSchedule;
  const iso = () => new Date(now()).toISOString();

  const read = () =>
    db.prepare("select * from sync_state where id = 1").get() as StateRow;
  const patch = (fields: Partial<StateRow>) => {
    const keys = Object.keys(fields);
    db.prepare(
      `update sync_state set ${keys.map((k) => `${k} = @${k}`).join(", ")} where id = 1`,
    ).run(fields);
  };

  // One pass at a time: ticks and operator commands queue behind each other.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const succeed = () =>
    patch({
      last_success_at: iso(),
      consecutive_failures: 0,
      last_error: null,
    });
  const fail = (error: unknown): never => {
    const e = error instanceof Error ? error : new Error(String(error));
    patch({
      consecutive_failures: read().consecutive_failures + 1,
      last_error: `${e.name}: ${e.message}`.slice(0, 300),
    });
    log?.warn({ err: e.name }, "contact sync failed; will retry");
    throw error;
  };

  /** Compare with a fresh full read; optionally repair. */
  async function compareAll(repair: boolean, force = false) {
    const at = iso();
    const book = activeSharedBookId(db);
    const { state, cards } = await fetchAllCards(client, book);
    const before = compareMirror(db, cards, at);
    let repaired: RepairResult | undefined;
    if (repair) {
      repaired = repairMirror(db, cards, before, state, at, {
        force,
        addressBookId: book,
      });
      patch({
        state_token: state,
        last_full_sync_at: at,
        deletions_held: repaired.deletionsHeld,
      });
      if (repaired.deletionsHeld > 0) {
        log?.warn(
          { held: repaired.deletionsHeld, mirror: before.mirrorCount },
          "contact deletions held back by the safety threshold; run repair with force to apply",
        );
      }
    }
    const report = repair ? compareMirror(db, cards, at) : before;
    report.deletionsHeld = repaired?.deletionsHeld ?? 0;
    if (!isClean(report)) {
      log?.warn(
        {
          missing: report.missingInMirror.length,
          orphans: report.orphansInMirror.length,
          mismatched: report.mismatched.length,
        },
        "contact mirror drift detected",
      );
    }
    patch({
      last_reconcile_at: at,
      last_drift_json: JSON.stringify(report),
    });
    return { before, report, repaired };
  }

  async function incremental(token: string): Promise<void> {
    const changes = await client.collectContactChanges(token);
    const book = activeSharedBookId(db);
    const wanted = [...changes.created, ...changes.updated];
    const fetched: { list: ContactCard[]; notFound: string[] } =
      wanted.length > 0
        ? await client.getContacts(wanted)
        : { list: [], notFound: [] };
    // Once the shared book is in use, a card outside it is not a CRM contact:
    // one that left the book is treated like a destroyed one.
    const inBook = (card: ContactCard) =>
      book === null ||
      (typeof card.addressBookIds === "object" &&
        card.addressBookIds !== null &&
        (card.addressBookIds as Record<string, unknown>)[book] === true);
    const list = fetched.list.filter(inBook);
    const notFound = [
      ...fetched.notFound,
      ...fetched.list.filter((c) => !inBook(c)).map((c) => c.id),
    ];
    const at = iso();
    const mirrorCount = mirrorSize(db);
    const doomed = [...new Set([...changes.destroyed, ...notFound])].filter(
      (id) =>
        db.prepare("select 1 from contact_refs where stalwart_id = ?").get(id),
    );
    const held = deletionsExceedThreshold(
      mirrorCount,
      doomed.length,
      doomed.length >= mirrorCount,
    );
    db.transaction(() => {
      for (const card of list) applyCard(db, card, changes.newState, at, book);
      if (!held) for (const id of doomed) removeContact(db, id);
      patch({
        state_token: changes.newState,
        ...(held
          ? { deletions_held: read().deletions_held + doomed.length }
          : {}),
      });
    })();
    if (held) {
      log?.warn(
        { held: doomed.length, mirror: mirrorCount },
        "contact deletions held back by the safety threshold; run repair with force to apply",
      );
    }
  }

  async function pass(): Promise<void> {
    // The book migration rewires the mirror: leave it alone until it is done.
    if (isLockHeld(db, BOOK_MIGRATION_LOCK, new Date(now()))) {
      log?.info({}, "contact sync skipped: the book migration is running");
      return;
    }
    const token = read().state_token;
    patch({ last_attempt_at: iso() });
    try {
      if (token === null) {
        await compareAll(true);
      } else {
        try {
          await incremental(token);
        } catch (error) {
          // The state is too old for Stalwart: start over with a full import.
          if (!(error instanceof JmapCannotCalculateChangesError)) throw error;
          await compareAll(true);
        }
      }
      const last = read().last_reconcile_at;
      if (last === null || now() - Date.parse(last) >= reconcileEveryMs) {
        await compareAll(false);
      }
      succeed();
    } catch (error) {
      fail(error);
    }
  }

  const tick = (): Promise<void> => exclusive(pass);
  let stopTimer: (() => void) | undefined;

  return {
    /** One sync pass (incremental, or a full import if there is no state yet). */
    tick,

    /** The service-account client, for operator commands that run beside the sync. */
    client,

    /** Run `fn` when no sync pass is running, and keep passes waiting meanwhile. */
    exclusive,

    /** Compare the whole mirror with Stalwart and store the report. Changes nothing. */
    reconcile: () =>
      exclusive(async () => {
        try {
          const { report } = await compareAll(false);
          succeed();
          return report;
        } catch (error) {
          return fail(error);
        }
      }),

    /** Compare, then bring the mirror to Stalwart's content. */
    repair: (options: { force?: boolean } = {}) =>
      exclusive(async () => {
        try {
          const { before, repaired } = await compareAll(true, options.force);
          succeed();
          return { before, repaired: repaired as RepairResult };
        } catch (error) {
          return fail(error);
        }
      }),

    /** Run a pass now, then every `intervalMs`. Failures are kept in the state. */
    start(): void {
      if (stopTimer) return;
      const run = () => void tick().catch(() => undefined);
      run();
      stopTimer = schedule(run, intervalMs);
    },

    /** Stop polling and wait for the pass in progress. */
    async stop(): Promise<void> {
      stopTimer?.();
      stopTimer = undefined;
      await chain;
    },

    /** True when the last attempt failed: contact writes answer 503. */
    isDown: (): boolean => read().consecutive_failures > 0,

    retryAfterSeconds: Math.ceil(intervalMs / 1000),

    status(): SyncStatus {
      const s = read();
      const { n } = db
        .prepare("select count(*) as n from contact_refs")
        .get() as { n: number };
      return {
        stalwart:
          s.consecutive_failures > 0
            ? "down"
            : s.last_success_at
              ? "up"
              : "unknown",
        polling: stopTimer !== undefined,
        intervalSeconds: Math.ceil(intervalMs / 1000),
        lastAttemptAt: s.last_attempt_at,
        lastSuccessAt: s.last_success_at,
        lastFullSyncAt: s.last_full_sync_at,
        lastReconcileAt: s.last_reconcile_at,
        consecutiveFailures: s.consecutive_failures,
        lastError: s.last_error,
        deletionsHeld: s.deletions_held,
        hasStateToken: s.state_token !== null,
        mirrorCount: n,
        drift: s.last_drift_json ? JSON.parse(s.last_drift_json) : null,
      };
    },
  };
}
