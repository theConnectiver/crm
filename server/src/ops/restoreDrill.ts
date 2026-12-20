import Database from "better-sqlite3";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Db } from "../db/open.ts";
import {
  BackupError,
  assertIntegrity,
  listBackups,
  type SchedulerLog,
} from "./backup.ts";

/**
 * Nightly restore drill (AI-5): restores the latest backup into a temporary
 * file, checks it and compares its main table row counts with the live
 * database. The live database file is never opened for write and never
 * replaced; the only write is the outcome row appended to `restore_drills`.
 */

/**
 * Core CRM tables whose row counts the drill compares between the restored
 * backup and the live database. Server-state tables (sessions, cursors, audit
 * log, the drill history itself...) are left out: they legitimately change
 * between the nightly backup and the drill.
 */
export const MAIN_TABLES = [
  "users",
  "organizations",
  "sales",
  "companies",
  "contact_refs",
  "contact_addresses",
  "contact_notes",
  "tags",
  "tasks",
  "deals",
  "deal_notes",
  "products",
  "quotes",
  "quote_lines",
  "appointments",
  "mail_links",
  "attachments",
] as const;

export type RestoreDrillResult = {
  passed: boolean;
  /** Name of the restored backup file, null when the drill found none. */
  backup: string | null;
  ranAt: string;
  detail: string;
};

function tableExists(db: Db, table: string): boolean {
  return (
    db
      .prepare("select 1 from sqlite_master where type = 'table' and name = ?")
      .get(table) !== undefined
  );
}

function countRows(db: Db, table: string): number {
  return (
    db.prepare(`select count(*) as n from "${table}"`).get() as { n: number }
  ).n;
}

function record(db: Db, result: RestoreDrillResult): RestoreDrillResult {
  db.prepare(
    "insert into restore_drills (ran_at, backup, passed, detail) values (?, ?, ?, ?)",
  ).run(result.ranAt, result.backup, result.passed ? 1 : 0, result.detail);
  return result;
}

/**
 * Compare the restored copy at `temp` with the live database. The backup can
 * be up to 24h old, so on an active CRM the row counts legitimately drift:
 * differences are reported as information, never as a failure. The drill
 * fails only when the copy lost data: a main table missing from the restored
 * copy, or a table non-empty in live but empty in the backup. Throws when
 * the copy cannot be read.
 */
function compareWithLive(
  db: Db,
  temp: string,
): { passed: boolean; detail: string } {
  const restored = new Database(temp, { readonly: true, fileMustExist: true });
  try {
    const failures: string[] = [];
    const differences: string[] = [];
    for (const table of MAIN_TABLES) {
      if (!tableExists(restored, table)) {
        failures.push(`${table}: missing in the restored copy`);
        continue;
      }
      if (!tableExists(db, table)) {
        // A migrated live database always has the main tables; a live-side
        // anomaly is reported, not blamed on the backup.
        differences.push(`${table}: missing in the live database`);
        continue;
      }
      const inBackup = countRows(restored, table);
      const inLive = countRows(db, table);
      if (inLive > 0 && inBackup === 0) {
        failures.push(
          `${table}: empty in the backup but ${inLive} row(s) in live`,
        );
      } else if (inBackup !== inLive) {
        differences.push(`${table}: backup ${inBackup} != live ${inLive}`);
      }
    }
    const parts: string[] = [];
    if (failures.length > 0) {
      parts.push(`data loss vs live: ${failures.join("; ")}`);
    }
    if (differences.length > 0) {
      parts.push(`row count differences vs live: ${differences.join("; ")}`);
    }
    if (failures.length > 0) {
      return { passed: false, detail: parts.join("; ") };
    }
    return parts.length === 0
      ? {
          passed: true,
          detail: "integrity ok, main table row counts match the live database",
        }
      : { passed: true, detail: `integrity ok, ${parts.join("; ")}` };
  } finally {
    restored.close();
  }
}

/**
 * Run one drill against the newest backup in `dir` and record the outcome.
 * A failure (no backup, corrupt file, data loss vs live) is recorded, logged
 * as an error and returned as `passed: false`; it never throws for those
 * cases. Row count drift against the live database is reported in the detail
 * without failing the drill. The temporary copy is always deleted, whatever
 * the outcome.
 */
export function runRestoreDrill(
  db: Db,
  dir: string,
  log: SchedulerLog,
  now: Date = new Date(),
): RestoreDrillResult {
  const ranAt = now.toISOString();
  const newest = listBackups(dir).at(-1);
  if (!newest) {
    const result = record(db, {
      passed: false,
      backup: null,
      ranAt,
      detail: `no backup found in ${dir}`,
    });
    log.error(new BackupError(result.detail), "restore drill failed");
    return result;
  }
  // A disposable copy in the system temp folder, removed in all cases.
  const tempDir = mkdtempSync(join(tmpdir(), "crm-restore-drill-"));
  const temp = join(tempDir, "restore.db");
  let outcome: { passed: boolean; detail: string };
  try {
    copyFileSync(join(dir, newest), temp);
    assertIntegrity(temp);
    outcome = compareWithLive(db, temp);
  } catch (error) {
    outcome = {
      passed: false,
      detail: error instanceof Error ? error.message : String(error),
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  const result = record(db, {
    passed: outcome.passed,
    backup: newest,
    ranAt,
    detail: outcome.detail,
  });
  if (!result.passed) {
    log.error(new BackupError(result.detail), "restore drill failed");
  }
  return result;
}

export type RestoreDrillScheduler = { stop: () => Promise<void> };

/**
 * Run `runRestoreDrill` every `settings.intervalMs` against the newest backup
 * in `settings.dir`; the first run is due one interval after the previous
 * drill (one interval after start when there is none). Disabled when
 * `intervalMs` is 0. A failed run is recorded and logged, the schedule goes
 * on. `stop` waits for a run in flight.
 */
export function startRestoreDrillScheduler(
  db: Db,
  settings: { dir: string; intervalMs: number },
  log: SchedulerLog,
): RestoreDrillScheduler {
  if (settings.intervalMs <= 0) {
    log.info(
      "scheduled restore drills disabled (RESTORE_DRILL_INTERVAL_HOURS=0)",
    );
    return { stop: async () => {} };
  }
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let stopped = false;

  const firstDelay = (): number => {
    const row = db
      .prepare("select max(ran_at) as last from restore_drills")
      .get() as { last: string | null };
    if (!row.last) return settings.intervalMs;
    const age = Date.now() - Date.parse(row.last);
    return Number.isFinite(age)
      ? Math.max(0, settings.intervalMs - age)
      : settings.intervalMs;
  };
  const schedule = (delay: number) => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = run();
    }, delay);
    timer.unref();
  };
  const run = async () => {
    let passed = false;
    try {
      passed = runRestoreDrill(db, settings.dir, log).passed;
    } catch (error) {
      log.error(error, "scheduled restore drill failed");
    }
    // The next timer exists before the outcome is logged, so a log listener
    // always sees the schedule already in place.
    schedule(settings.intervalMs);
    if (passed) log.info("restore drill passed");
  };
  schedule(firstDelay());
  return {
    stop: async () => {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  };
}
