import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  BackupError,
  backupAndPrune,
  createBackup,
  listBackups,
  pruneBackups,
  restoreBackup,
  startBackupScheduler,
} from "../src/ops/backup.ts";
import { SESSION_SECRET, tempDir } from "./helpers.ts";

const BACKUP_CLI = fileURLToPath(
  new URL("../src/ops/backup.ts", import.meta.url),
);

let db: Db | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
  vi.useRealTimers();
});

function freshDb(): { db: Db; path: string; dir: string } {
  const dir = tempDir();
  const path = join(dir, "crm.db");
  db = openDatabase(path);
  migrate(db);
  return { db, path, dir };
}

function rowCounts(file: string): Record<string, number> {
  const conn = new Database(file, { readonly: true });
  try {
    const tables = conn
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
      )
      .all() as { name: string }[];
    return Object.fromEntries(
      tables.map(({ name }) => [
        name,
        (
          conn.prepare(`select count(*) as n from "${name}"`).get() as {
            n: number;
          }
        ).n,
      ]),
    );
  } finally {
    conn.close();
  }
}

function mode(path: string): number {
  return statSync(path).mode & 0o777;
}

/**
 * Log sink for the scheduler: `untilWritten(n)` resolves once n backups have
 * been reported, so tests wait on the outcome itself, never on a delay.
 */
function scheduleLog() {
  const errors: unknown[] = [];
  let written = 0;
  let waiters: { n: number; resolve: () => void }[] = [];
  return {
    errors,
    log: {
      info: (msg: string) => {
        if (!msg.startsWith("backup written")) return;
        written++;
        const ready = waiters.filter((w) => written >= w.n);
        waiters = waiters.filter((w) => written < w.n);
        for (const w of ready) w.resolve();
      },
      error: (error: unknown) => {
        errors.push(error);
      },
    },
    untilWritten: (n: number) =>
      new Promise<void>((resolve) => {
        if (written >= n) resolve();
        else waiters.push({ n, resolve });
      }),
  };
}

describe("backup and restore", () => {
  it("backs up under concurrent writes, then restores into a new file with equal counts", async () => {
    const { db: live, dir } = freshDb();
    live.exec("create table load (id integer primary key, v text not null)");
    const seed = live.prepare("insert into load (v) values (?)");
    live.transaction(() => {
      for (let i = 0; i < 20_000; i++) seed.run(`seed-${i}`);
    })();

    // Writer: a second connection to the same database, inserting between
    // event-loop turns while the backup runs on the first one. Its batches
    // are capped: each foreign commit makes SQLite restart the backup, so an
    // endless writer would starve it.
    const second = openDatabase(join(dir, "crm.db"));
    const insert = second.prepare("insert into load (v) values (?)");
    const writer = (async () => {
      for (let batch = 0; batch < 20; batch++) {
        second.transaction(() => {
          for (let i = 0; i < 50; i++) insert.run("live");
        })();
        await new Promise((r) => setImmediate(r));
      }
    })();
    const file = await createBackup(live, join(dir, "backups"));
    await writer;
    second.close();

    // The backup is a consistent snapshot: it passed integrity_check inside
    // createBackup, and holds at least the seed rows.
    const copy = rowCounts(file);
    const liveCounts = rowCounts(join(dir, "crm.db"));
    expect(copy.load).toBeGreaterThanOrEqual(20_000);
    expect(copy.load).toBeLessThanOrEqual(liveCounts.load ?? 0);

    const target = join(dir, "restored", "crm.db");
    restoreBackup(file, target);
    expect(rowCounts(target)).toEqual(copy);
    const check = new Database(target, { readonly: true });
    expect(check.pragma("integrity_check", { simple: true })).toBe("ok");
    check.close();
    const names = readdirSync(join(dir, "backups"));
    expect(names.some((n) => n.endsWith(".tmp"))).toBe(false);
  });

  it("restored database keeps every migrated table's rows", async () => {
    const { db: live, dir } = freshDb();
    live.exec("create table notes (id integer primary key, v text)");
    live.exec("insert into notes (v) values ('a'), ('b'), ('c')");
    const file = await createBackup(live, join(dir, "b"));
    const target = join(dir, "again.db");
    restoreBackup(file, target);
    expect(rowCounts(target)).toEqual(rowCounts(file));
    expect(rowCounts(target).notes).toBe(3);
  });

  it("keeps only the newest BACKUP_KEEP backups and ignores other files", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    const base = Date.parse("2026-11-01T00:00:00Z");
    for (let i = 0; i < 5; i++) {
      await backupAndPrune(
        live,
        { dir: backups, keep: 3 },
        new Date(base + i * 1000),
      );
    }
    writeFileSync(join(backups, "notes.txt"), "keep me");
    const names = listBackups(backups);
    expect(names).toHaveLength(3);
    expect(names[0]).toContain("20261101T000002");
    expect(names[2]).toContain("20261101T000004");
    expect(pruneBackups(backups, 3)).toEqual([]);
    expect(existsSync(join(backups, "notes.txt"))).toBe(true);
  });

  it("removes an orphan temp file left by a killed backup, keeping other files", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    await createBackup(live, backups, new Date("2026-11-01T00:00:00Z"));
    writeFileSync(join(backups, "crm-20261101T000001000Z.db.tmp"), "partial");
    writeFileSync(join(backups, "notes.txt"), "keep me");

    await createBackup(live, backups, new Date("2026-11-01T00:00:02Z"));

    expect(readdirSync(backups).sort()).toEqual([
      "crm-20261101T000000000Z.db",
      "crm-20261101T000002000Z.db",
      "notes.txt",
    ]);
  });

  it("retention also removes orphan temp files", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "crm-20261101T000001000Z.db.tmp"), "partial");
    writeFileSync(join(dir, "notes.txt"), "keep me");

    expect(pruneBackups(dir, 7)).toEqual([]);

    expect(readdirSync(dir).sort()).toEqual(["notes.txt"]);
  });

  it("keeps backups private: 0600 files in a 0700 folder, even when the folder pre-exists", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    mkdirSync(backups);
    chmodSync(backups, 0o755);

    const file = await createBackup(live, backups);

    expect(mode(backups)).toBe(0o700);
    expect(mode(file)).toBe(0o600);
  });

  it("refuses to restore onto a database a server holds open", async () => {
    const { db: live, path, dir } = freshDb();
    const file = await createBackup(live, join(dir, "backups"));
    live.exec("create table t (x)");
    live.exec("insert into t values (1)");
    expect(() => restoreBackup(file, path)).toThrow(/Stop the server/);
    expect(rowCounts(path).t).toBe(1);
  });

  it("restores over a closed database and keeps the previous file", async () => {
    const { db: live, path, dir } = freshDb();
    live.exec("create table t (x)");
    const file = await createBackup(live, join(dir, "backups"));
    live.exec("insert into t values (1)");
    live.close();
    db = undefined;
    const { previous } = restoreBackup(file, path);
    expect(rowCounts(path).t).toBe(0);
    expect(previous && rowCounts(previous).t).toBe(1);
  });

  it("refuses a corrupt backup and leaves the target untouched", () => {
    const dir = tempDir();
    const bad = join(dir, "crm-20261101T000000000Z.db");
    writeFileSync(bad, "this is not a database".repeat(200));
    const target = join(dir, "crm.db");
    expect(() => restoreBackup(bad, target)).toThrow();
    expect(existsSync(target)).toBe(false);
    expect(() => restoreBackup(join(dir, "missing.db"), target)).toThrow(
      BackupError,
    );
  });

  it("runs on a schedule and can be disabled", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-11-29T10:00:00Z"));
    const { db: live, dir } = freshDb();
    const sink = scheduleLog();
    const off = startBackupScheduler(
      live,
      { intervalMs: 0, dir: join(dir, "off"), keep: 2 },
      sink.log,
    );
    await off.stop();
    expect(existsSync(join(dir, "off"))).toBe(false);

    const on = startBackupScheduler(
      live,
      { intervalMs: 1000, dir: join(dir, "on"), keep: 2 },
      sink.log,
    );
    // No backup exists yet, so the first run is due at once.
    await vi.advanceTimersByTimeAsync(0);
    await sink.untilWritten(1);
    await vi.advanceTimersByTimeAsync(1000);
    await sink.untilWritten(2);
    await vi.advanceTimersByTimeAsync(1000);
    await sink.untilWritten(3);
    await on.stop();

    expect(listBackups(join(dir, "on"))).toHaveLength(2);
    expect(sink.errors).toEqual([]);
  });

  it("waits a full interval after a recent backup before the first run", async () => {
    const instant = Date.parse("2026-11-29T10:00:00Z");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(instant);
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    const first = await createBackup(live, backups, new Date(instant));
    utimesSync(first, new Date(instant), new Date(instant));
    const sink = scheduleLog();
    const sched = startBackupScheduler(
      live,
      { intervalMs: 3_600_000, dir: backups, keep: 7 },
      sink.log,
    );

    await vi.advanceTimersByTimeAsync(3_599_999);
    expect(listBackups(backups)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    await sink.untilWritten(1);
    await sched.stop();
    expect(listBackups(backups)).toHaveLength(2);
  });

  it("reads backup settings from the environment with documented defaults", () => {
    const dataDir = tempDir();
    const env = {
      DATABASE_PATH: join(dataDir, "crm.db"),
      SESSION_SECRET,
    };
    expect(loadConfig(env).backup).toEqual({
      intervalMs: 86_400_000,
      dir: join(dataDir, "backups"),
      keep: 7,
    });
    expect(
      loadConfig({
        ...env,
        BACKUP_INTERVAL_HOURS: "0",
        BACKUP_DIR: "/x",
        BACKUP_KEEP: "3",
      }).backup,
    ).toEqual({ intervalMs: 0, dir: "/x", keep: 3 });
    expect(() => loadConfig({ ...env, BACKUP_KEEP: "0" })).toThrow(
      /BACKUP_KEEP/,
    );
  });

  it("CLI backs up then restores through the script, whatever the working directory", () => {
    const { db: live, path, dir } = freshDb();
    live.exec("create table t (x)");
    live.exec("insert into t values (1), (2)");
    const env = {
      ...process.env,
      DATABASE_PATH: path,
      BACKUP_DIR: join(dir, "cli"),
    };
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [BACKUP_CLI, ...args], {
        cwd: dir,
        env,
        encoding: "utf8",
      });
    const made = run("backup");
    expect(made.status, made.stderr).toBe(0);
    const [name] = listBackups(join(dir, "cli"));
    const file = join(dir, "cli", name ?? "");
    expect(run("restore", file).status).toBe(1);
    live.close();
    db = undefined;
    const restored = run("restore", file);
    expect(restored.status, restored.stderr).toBe(0);
    expect(rowCounts(path).t).toBe(2);
    expect(run().status).toBe(2);
  });
});
