import { readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createBackup, listBackups } from "../src/ops/backup.ts";
import {
  runRestoreDrill,
  startRestoreDrillScheduler,
} from "../src/ops/restoreDrill.ts";
import { makeAdminApp } from "./admin-helpers.ts";
import { tempDir } from "./helpers.ts";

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

/** Leftover drill directories in the system temp folder. */
function drillTempDirs(): string[] {
  return readdirSync(tmpdir()).filter((n) =>
    n.startsWith("crm-restore-drill-"),
  );
}

type DrillRow = {
  ran_at: string;
  backup: string | null;
  passed: number;
  detail: string;
};

function drillRows(db: Db): DrillRow[] {
  return db
    .prepare(
      "select ran_at, backup, passed, detail from restore_drills order by id",
    )
    .all() as DrillRow[];
}

/**
 * Log sink for the drill: `untilRun(n)` resolves once n drills have reported
 * their outcome (one info or error line each), so tests wait on the outcome
 * itself, never on a delay.
 */
function drillLog() {
  const errors: unknown[] = [];
  const infos: string[] = [];
  let runs = 0;
  let waiters: { n: number; resolve: () => void }[] = [];
  const bump = () => {
    runs++;
    const ready = waiters.filter((w) => runs >= w.n);
    waiters = waiters.filter((w) => runs < w.n);
    for (const w of ready) w.resolve();
  };
  return {
    errors,
    infos,
    log: {
      info: (msg: string) => {
        infos.push(msg);
        if (msg === "restore drill passed") bump();
      },
      error: (error: unknown, msg: string) => {
        errors.push(error);
        if (msg === "restore drill failed") bump();
      },
    },
    untilRun: (n: number) =>
      new Promise<void>((resolve) => {
        if (runs >= n) resolve();
        else waiters.push({ n, resolve });
      }),
  };
}

const silentLog = { info: () => {}, error: () => {} };

describe("restore drill", () => {
  it("passes a good backup, records the result and removes the temp file", async () => {
    const { db: live, dir } = freshDb();
    live
      .prepare("insert into tags (name, color) values (?, ?)")
      .run("vip", "#fff");
    live.prepare("insert into companies (name) values (?)").run("Acme");
    const backups = join(dir, "backups");
    const file = await createBackup(live, backups);
    const sink = drillLog();

    const result = runRestoreDrill(live, backups, sink.log);

    expect(result.passed).toBe(true);
    expect(result.backup).toBe(basename(file));
    expect(sink.errors).toEqual([]);
    expect(drillRows(live)).toEqual([
      {
        ran_at: result.ranAt,
        backup: basename(file),
        passed: 1,
        detail: result.detail,
      },
    ]);
    expect(drillTempDirs()).toEqual([]);
  });

  it("fails a corrupted backup, reports it and removes the temp file", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    const file = await createBackup(live, backups);
    writeFileSync(file, "this is not a database".repeat(200));
    const sink = drillLog();

    const result = runRestoreDrill(live, backups, sink.log);

    expect(result.passed).toBe(false);
    expect(result.backup).toBe(basename(file));
    expect(sink.errors).toHaveLength(1);
    const rows = drillRows(live);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.passed).toBe(0);
    expect(rows[0]?.backup).toBe(basename(file));
    expect(drillTempDirs()).toEqual([]);
  });

  it("passes when the live database drifted since the backup, reporting the differences", async () => {
    const { db: live, dir } = freshDb();
    live
      .prepare("insert into tags (name, color) values (?, ?)")
      .run("vip", "#fff");
    live
      .prepare("insert into tags (name, color) values (?, ?)")
      .run("old", "#000");
    live.prepare("insert into companies (name) values (?)").run("Acme");
    live.prepare("insert into companies (name) values (?)").run("Globex");
    const backups = join(dir, "backups");
    await createBackup(live, backups);
    // Writes after the backup: a new row and one deleted row. A backup up to
    // 24h old drifts from the live database on an active CRM; that drift is
    // information, not a failure.
    live
      .prepare("insert into tags (name, color) values (?, ?)")
      .run("late", "#123");
    live.prepare("delete from companies where name = ?").run("Globex");
    const sink = drillLog();

    const result = runRestoreDrill(live, backups, sink.log);

    expect(result.passed).toBe(true);
    expect(result.detail).toMatch(/tags: backup 2 != live 3/);
    expect(result.detail).toMatch(/companies: backup 2 != live 1/);
    expect(sink.errors).toEqual([]);
    expect(drillRows(live)[0]?.passed).toBe(1);
    expect(drillTempDirs()).toEqual([]);
  });

  it("fails when a table non-empty in live is empty in the backup", async () => {
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    await createBackup(live, backups);
    // A write after the backup: the restored copy has an empty table where
    // the live database holds data.
    live
      .prepare("insert into tags (name, color) values (?, ?)")
      .run("late", "#000");
    const sink = drillLog();

    const result = runRestoreDrill(live, backups, sink.log);

    expect(result.passed).toBe(false);
    expect(result.detail).toMatch(/tags: empty in the backup/);
    expect(sink.errors).toHaveLength(1);
    expect(drillRows(live)[0]?.passed).toBe(0);
    expect(drillTempDirs()).toEqual([]);
  });

  it("records a failure when no backup exists", () => {
    const { db: live, dir } = freshDb();
    const sink = drillLog();

    const result = runRestoreDrill(live, join(dir, "empty"), sink.log);

    expect(result.passed).toBe(false);
    expect(result.backup).toBeNull();
    expect(sink.errors).toHaveLength(1);
    expect(drillRows(live)).toEqual([
      {
        ran_at: result.ranAt,
        backup: null,
        passed: 0,
        detail: result.detail,
      },
    ]);
    expect(drillTempDirs()).toEqual([]);
  });

  it("never touches the live database or the backup file", async () => {
    const { db: live, dir } = freshDb();
    live.exec("create table sentinel (x)");
    live.exec("insert into sentinel values (1)");
    const backups = join(dir, "backups");
    const file = await createBackup(live, backups);
    const sizeBefore = statSync(file).size;
    const namesBefore = readdirSync(dir).sort();

    const result = runRestoreDrill(live, backups, silentLog);

    expect(result.passed).toBe(true);
    // The live database still holds its own rows, plus only the history row.
    expect(live.prepare("select count(*) as n from sentinel").get()).toEqual({
      n: 1,
    });
    expect(drillRows(live)).toHaveLength(1);
    // No restore artifact next to the live database, backup file untouched.
    expect(readdirSync(dir).sort()).toEqual(namesBefore);
    expect(statSync(file).size).toBe(sizeBefore);
    expect(listBackups(backups)).toEqual([basename(file)]);
    expect(drillTempDirs()).toEqual([]);
  });
});

describe("restore drill scheduler", () => {
  it("is disabled when the interval is 0", async () => {
    const { db: live, dir } = freshDb();
    const sink = drillLog();
    const sched = startRestoreDrillScheduler(
      live,
      { dir: join(dir, "backups"), intervalMs: 0 },
      sink.log,
    );
    await sched.stop();
    expect(drillRows(live)).toEqual([]);
    expect(sink.errors).toEqual([]);
  });

  it("runs one interval after start when no drill has been recorded", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-11-29T10:00:00Z"));
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    await createBackup(live, backups, new Date("2026-11-29T09:00:00Z"));
    const sink = drillLog();
    const sched = startRestoreDrillScheduler(
      live,
      { dir: backups, intervalMs: 3_600_000 },
      sink.log,
    );

    await vi.advanceTimersByTimeAsync(3_599_999);
    expect(drillRows(live)).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    await sink.untilRun(1);
    expect(drillRows(live)).toHaveLength(1);
    expect(drillRows(live)[0]?.passed).toBe(1);

    await vi.advanceTimersByTimeAsync(3_600_000);
    await sink.untilRun(2);
    expect(drillRows(live)).toHaveLength(2);
    expect(sink.errors).toEqual([]);
    await sched.stop();
  });

  it("waits the rest of the interval after a recent drill", async () => {
    const instant = Date.parse("2026-11-29T10:00:00Z");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(instant);
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    await createBackup(live, backups, new Date(instant - 3_600_000));
    // A drill ran 30 minutes ago: the next is due in 30 minutes.
    live
      .prepare(
        "insert into restore_drills (ran_at, backup, passed, detail) values (?, ?, 1, 'ok')",
      )
      .run(new Date(instant - 1_800_000).toISOString(), "crm-x.db");
    const sink = drillLog();
    const sched = startRestoreDrillScheduler(
      live,
      { dir: backups, intervalMs: 3_600_000 },
      sink.log,
    );

    await vi.advanceTimersByTimeAsync(1_799_999);
    expect(drillRows(live)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);
    await sink.untilRun(1);
    expect(drillRows(live)).toHaveLength(2);
    await sched.stop();
  });

  it("logs a failure, records it and keeps the schedule going", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-11-29T10:00:00Z"));
    const { db: live, dir } = freshDb();
    const backups = join(dir, "backups");
    const file = await createBackup(
      live,
      backups,
      new Date("2026-11-29T09:00:00Z"),
    );
    const sink = drillLog();
    const sched = startRestoreDrillScheduler(
      live,
      { dir: backups, intervalMs: 3_600_000 },
      sink.log,
    );

    await vi.advanceTimersByTimeAsync(3_600_000);
    await sink.untilRun(1);
    expect(drillRows(live)[0]?.passed).toBe(1);

    // The backup gets corrupted before the next nightly run.
    writeFileSync(file, "this is not a database".repeat(200));
    await vi.advanceTimersByTimeAsync(3_600_000);
    await sink.untilRun(2);
    expect(sink.errors).toHaveLength(1);
    expect(drillRows(live)[1]?.passed).toBe(0);

    // The schedule goes on after a failure.
    await vi.advanceTimersByTimeAsync(3_600_000);
    await sink.untilRun(3);
    expect(drillRows(live)).toHaveLength(3);
    expect(drillTempDirs()).toEqual([]);
    await sched.stop();
  });
});

describe("ops status route", () => {
  it("lists the drill results to the super-admin only", async () => {
    const { app, db: adminDb, root, a } = await makeAdminApp();
    const insert = adminDb.prepare(
      "insert into restore_drills (ran_at, backup, passed, detail) values (?, ?, ?, ?)",
    );
    insert.run(
      "2026-11-29T03:00:00.000Z",
      "crm-20261129T030000000Z.db",
      1,
      "integrity ok, main table row counts match the live database",
    );
    insert.run(
      "2026-11-30T03:00:00.000Z",
      null,
      0,
      "no backup found in /data/backups",
    );

    const res = await app.inject({
      url: "/api/admin/restore-drills",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      {
        id: 2,
        ranAt: "2026-11-30T03:00:00.000Z",
        backup: null,
        passed: false,
        detail: "no backup found in /data/backups",
      },
      {
        id: 1,
        ranAt: "2026-11-29T03:00:00.000Z",
        backup: "crm-20261129T030000000Z.db",
        passed: true,
        detail: "integrity ok, main table row counts match the live database",
      },
    ]);

    const forbidden = await app.inject({
      url: "/api/admin/restore-drills",
      headers: a.headers,
    });
    expect(forbidden.statusCode).toBe(403);
    const anonymous = await app.inject({
      url: "/api/admin/restore-drills",
      headers: {
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
