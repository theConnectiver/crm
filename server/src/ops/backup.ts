import Database from "better-sqlite3";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadBackupSettings, type BackupSettings } from "./settings.ts";

export type Db = Database.Database;

export class BackupError extends Error {}

const BACKUP_NAME = /^crm-\d{8}T\d{9}Z\.db$/;
// Left behind when the process dies mid-backup (`<backup>.tmp` and sidecars).
const ORPHAN_TEMP = /^crm-.+\.db\.tmp(-wal|-shm)?$/;

/** `crm-20261129T101530123Z.db`: sorts lexically in chronological order. */
export function backupFileName(now: Date = new Date()): string {
  return `crm-${now.toISOString().replace(/[-:.]/g, "")}.db`;
}

/**
 * The copy inherits WAL mode from the source. Switching it back to a rollback
 * journal on close leaves one self-contained file, with no `-wal`/`-shm`
 * sidecars that would otherwise be left beside the renamed backup.
 */
function toRollbackJournal(file: string): void {
  const conn = new Database(file, { fileMustExist: true });
  try {
    conn.pragma("journal_mode = DELETE");
  } finally {
    conn.close();
  }
}

/** Throws unless `PRAGMA integrity_check` answers exactly `ok`. */
export function assertIntegrity(file: string): void {
  const check = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const rows = check.pragma("integrity_check") as {
      integrity_check: string;
    }[];
    const first = rows[0]?.integrity_check;
    if (rows.length !== 1 || first !== "ok") {
      throw new BackupError(
        `integrity_check failed for ${basename(file)}: ${rows
          .slice(0, 5)
          .map((r) => r.integrity_check)
          .join("; ")}`,
      );
    }
  } finally {
    check.close();
  }
}

/** Delete temporary files a killed backup left in `dir`. Returns their names. */
export function removeOrphanTemps(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const names = readdirSync(dir).filter((name) => ORPHAN_TEMP.test(name));
  for (const name of names) rmSync(join(dir, name), { force: true });
  return names;
}

/** Keep the `keep` newest backups, delete the rest. Returns deleted names. */
export function pruneBackups(dir: string, keep: number): string[] {
  removeOrphanTemps(dir);
  const names = listBackups(dir);
  const doomed = names.slice(0, Math.max(0, names.length - keep));
  for (const name of doomed) rmSync(join(dir, name), { force: true });
  return doomed;
}

/** Backup file names in `dir`, oldest first. Other files are never touched. */
export function listBackups(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME.test(name))
    .sort();
}

/**
 * Online backup of an open database: SQLite's backup API copies it while
 * readers and writers keep working. The copy goes to a temporary file, is
 * checked with `integrity_check`, then renamed, so a backup file never exists
 * half written or unchecked. Returns the final path.
 */
export async function createBackup(
  db: Db,
  dir: string,
  now: Date = new Date(),
): Promise<string> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // `mode` only applies when the folder is created; tighten an existing one too.
  chmodSync(dir, 0o700);
  removeOrphanTemps(dir);
  const final = join(dir, backupFileName(now));
  const temp = `${final}.tmp`;
  try {
    await db.backup(temp);
    toRollbackJournal(temp);
    assertIntegrity(temp);
    if (existsSync(final)) {
      throw new BackupError(`${basename(final)} already exists`);
    }
    renameSync(temp, final);
    chmodSync(final, 0o600);
  } catch (error) {
    rmSync(temp, { force: true });
    rmSync(`${temp}-wal`, { force: true });
    rmSync(`${temp}-shm`, { force: true });
    throw error;
  }
  return final;
}

/** Back up, then apply the retention. */
export async function backupAndPrune(
  db: Db,
  settings: Pick<BackupSettings, "dir" | "keep">,
  now: Date = new Date(),
): Promise<{ file: string; pruned: string[] }> {
  const file = await createBackup(db, settings.dir, now);
  return { file, pruned: pruneBackups(settings.dir, settings.keep) };
}

export type SchedulerLog = {
  info: (msg: string) => void;
  error: (obj: unknown, msg: string) => void;
};

export type BackupScheduler = { stop: () => Promise<void> };

/**
 * Run `backupAndPrune` every `intervalMs`; the first run is due one interval
 * after the newest existing backup (immediately if there is none or it is
 * older). Disabled when `intervalMs` is 0. A failed run is logged and the
 * schedule goes on. `stop` waits for a run in flight.
 */
export function startBackupScheduler(
  db: Db,
  settings: BackupSettings,
  log: SchedulerLog,
): BackupScheduler {
  if (settings.intervalMs <= 0) {
    log.info("scheduled backups disabled (BACKUP_INTERVAL_HOURS=0)");
    return { stop: async () => {} };
  }
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  let stopped = false;

  const firstDelay = (): number => {
    const newest = listBackups(settings.dir).at(-1);
    if (!newest) return 0;
    const age = Date.now() - statSync(join(settings.dir, newest)).mtimeMs;
    return Math.max(0, settings.intervalMs - age);
  };
  const schedule = (delay: number) => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = run();
    }, delay);
    timer.unref();
  };
  const run = async () => {
    const report = await backupAndPrune(db, settings).then(
      ({ file, pruned }) =>
        () =>
          log.info(
            `backup written: ${basename(file)}, pruned ${pruned.length}`,
          ),
      (error: unknown) => () => log.error(error, "scheduled backup failed"),
    );
    // The next timer exists before the outcome is logged, so a log listener
    // always sees the schedule already in place.
    schedule(settings.intervalMs);
    report();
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

const SIDECARS = ["-wal", "-shm"];

/**
 * Restore a backup file as the database at `target`. Refuses when `target`
 * looks open (a `-wal` or `-shm` file exists: stop the server first, a clean
 * stop removes them) and when the backup fails `integrity_check`. The copy is
 * written next to `target`, checked, then renamed over it; an existing
 * database is kept as `<target>.before-restore-<stamp>`.
 */
export function restoreBackup(
  backupFile: string,
  target: string,
  now: Date = new Date(),
): { restored: string; previous?: string } {
  if (!existsSync(backupFile)) {
    throw new BackupError(`backup file not found: ${backupFile}`);
  }
  if (resolve(backupFile) === resolve(target)) {
    throw new BackupError("the backup file is the target database");
  }
  const open = SIDECARS.map((s) => `${target}${s}`).filter(existsSync);
  if (open.length > 0) {
    throw new BackupError(
      `${target} is in use (found ${open.map((p) => basename(p)).join(", ")}). ` +
        "Stop the server so it closes the database, then restore.",
    );
  }
  assertIntegrity(backupFile);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.restore.tmp`;
  rmSync(temp, { force: true });
  try {
    copyFileSync(backupFile, temp);
    assertIntegrity(temp);
    let previous: string | undefined;
    if (existsSync(target)) {
      previous = `${target}.before-restore-${now.toISOString().replace(/[-:.]/g, "")}`;
      renameSync(target, previous);
    }
    renameSync(temp, target);
    return { restored: target, previous };
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function usage(): never {
  console.error(
    "usage: node src/ops/backup.ts backup\n" +
      "       node src/ops/backup.ts restore <backup-file>\n" +
      "reads DATABASE_PATH, BACKUP_DIR, BACKUP_KEEP from the environment",
  );
  process.exit(2);
}

async function cli(argv: string[]): Promise<void> {
  const [command, file] = argv;
  const databasePath = process.env.DATABASE_PATH;
  if (!databasePath || (command !== "backup" && command !== "restore")) usage();
  const settings = loadBackupSettings(process.env, databasePath);
  if (command === "backup") {
    const db = new Database(databasePath, { fileMustExist: true });
    db.pragma("busy_timeout = 5000");
    try {
      const { file: written, pruned } = await backupAndPrune(db, settings);
      process.stdout.write(
        `backup written: ${written} (integrity ok, pruned ${pruned.length})\n`,
      );
    } finally {
      db.close();
    }
    return;
  }
  if (!file) usage();
  const { restored, previous } = restoreBackup(file, databasePath);
  process.stdout.write(`restored ${file} to ${restored}` + "\n");
  if (previous)
    process.stdout.write(`previous database kept as ${previous}` + "\n");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  cli(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
