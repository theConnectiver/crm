import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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

let db: Db | undefined;
afterEach(() => {
  db?.close();
  db = undefined;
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

describe("backup and restore", () => {
  it("backs up under concurrent writes, then restores into a new file with equal counts", async () => {
    const { db: live, dir } = freshDb();
    live.exec("create table load (id integer primary key, v text not null)");
    const insert = live.prepare("insert into load (v) values (?)");
    live.transaction(() => {
      for (let i = 0; i < 20_000; i++) insert.run(`seed-${i}`);
    })();

    // Writer: keeps inserting between event-loop turns while the backup runs.
    let writing = true;
    const writer = (async () => {
      while (writing) {
        live.transaction(() => {
          for (let i = 0; i < 50; i++) insert.run("live");
        })();
        await new Promise((r) => setImmediate(r));
      }
    })();
    const file = await createBackup(live, join(dir, "backups"));
    writing = false;
    await writer;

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
    const { db: live, dir } = freshDb();
    const log = { info: () => {}, error: () => {} };
    const off = startBackupScheduler(
      live,
      { intervalMs: 0, dir: join(dir, "off"), keep: 2 },
      log,
    );
    await off.stop();
    expect(existsSync(join(dir, "off"))).toBe(false);

    const on = startBackupScheduler(
      live,
      { intervalMs: 40, dir: join(dir, "on"), keep: 2 },
      log,
    );
    const deadline = Date.now() + 5000;
    while (listBackups(join(dir, "on")).length < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    await on.stop();
    expect(listBackups(join(dir, "on")).length).toBeGreaterThanOrEqual(2);
  });

  it("waits a full interval after a recent backup before the first run", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    const first = await createBackup(live, backups);
    utimesSync(first, new Date(), new Date());
    const sched = startBackupScheduler(
      live,
      { intervalMs: 3_600_000, dir: backups, keep: 7 },
      { info: () => {}, error: () => {} },
    );
    await new Promise((r) => setTimeout(r, 100));
    await sched.stop();
    expect(listBackups(backups)).toHaveLength(1);
  });

  it("reads backup settings from the environment with documented defaults", () => {
    const env = {
      DATABASE_PATH: "/data/crm.db",
      SESSION_SECRET,
      OIDC_ADMIN_SUB: "sub",
    };
    expect(loadConfig(env).backup).toEqual({
      intervalMs: 86_400_000,
      dir: "/data/backups",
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

  it("CLI backs up then restores through node src/ops/backup.ts", () => {
    const { db: live, path, dir } = freshDb();
    live.exec("create table t (x)");
    live.exec("insert into t values (1), (2)");
    const env = {
      ...process.env,
      DATABASE_PATH: path,
      BACKUP_DIR: join(dir, "cli"),
    };
    const run = (...args: string[]) =>
      spawnSync("node", ["src/ops/backup.ts", ...args], {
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
