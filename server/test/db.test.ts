import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { defaultMigrationsDir, migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { tempDir } from "./helpers.ts";

let db: Db;
afterEach(() => db?.close());

function freshDb(): Db {
  db = openDatabase(join(tempDir(), "crm.db"));
  return db;
}

describe("database", () => {
  it("runs in WAL mode with foreign keys on", () => {
    freshDb();
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("applies migrations twice without error and without re-applying", () => {
    freshDb();
    const first = migrate(db);
    const second = migrate(db);
    const files = readdirSync(defaultMigrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    expect(first).toEqual(files);
    expect(second).toEqual([]);
    const count = db
      .prepare("select count(*) as n from schema_migrations")
      .get();
    expect(count).toEqual({ n: files.length });
  });

  it("creates the core tables and no auth tables", () => {
    freshDb();
    migrate(db);
    const names = (
      db
        .prepare("select name from sqlite_master where type = 'table'")
        .all() as {
        name: string;
      }[]
    ).map((r) => r.name);
    for (const table of [
      "contact_refs",
      "companies",
      "deals",
      "contact_notes",
      "deal_notes",
      "tasks",
      "tags",
      "sales",
    ]) {
      expect(names).toContain(table);
    }
    expect(names).not.toContain("contacts");
    expect(names).not.toContain("user_invitations");
  });

  it("allows a single owner row in sales", () => {
    freshDb();
    migrate(db);
    const insert = db.prepare("insert into sales (id, email) values (?, ?)");
    insert.run(1, "owner@example.com");
    expect(() => insert.run(2, "other@example.com")).toThrow(/CHECK/);
  });

  it("enforces foreign keys and cascades note deletion with the contact", () => {
    freshDb();
    migrate(db);
    expect(() =>
      db
        .prepare("insert into tasks (contact_id, text) values (999, 'x')")
        .run(),
    ).toThrow(/FOREIGN KEY/);
    db.prepare("insert into contact_refs (stalwart_id) values ('c1')").run();
    db.prepare(
      "insert into contact_notes (contact_id, text) values (1, 'n')",
    ).run();
    db.prepare("delete from contact_refs where id = 1").run();
    expect(db.prepare("select count(*) as n from contact_notes").get()).toEqual(
      { n: 0 },
    );
  });

  it("rejects invalid JSON in a json column and out-of-range closing dates", () => {
    freshDb();
    migrate(db);
    expect(() =>
      db
        .prepare(
          "insert into contact_refs (stalwart_id, email_jsonb) values ('c', '{bad')",
        )
        .run(),
    ).toThrow(/CHECK/);
    expect(() =>
      db
        .prepare(
          "insert into deals (name, stage, expected_closing_date) values ('d','s','12345-01-01')",
        )
        .run(),
    ).toThrow(/CHECK/);
  });

  it("purges the sessions that have no CRM user and keeps the others", () => {
    freshDb();
    const dir = join(tempDir(), "m");
    mkdirSync(dir);
    const all = readdirSync(defaultMigrationsDir).sort();
    const purge = all.find((f) => f.includes("purge_sessions_without_user"))!;
    for (const f of all.filter((f) => f !== purge)) {
      copyFileSync(join(defaultMigrationsDir, f), join(dir, f));
    }
    migrate(db, dir);
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-a', 'a@example.test', 'user', 0)",
    ).run();
    const session = db.prepare(
      "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, 0, 0)",
    );
    session.run("h1", "acc-a", "a@example.test");
    session.run("h2", "old-oidc-sub", "old@example.test");
    copyFileSync(join(defaultMigrationsDir, purge), join(dir, purge));
    migrate(db, dir);
    expect(db.prepare("select id_hash from sessions").all()).toEqual([
      { id_hash: "h1" },
    ]);
  });

  it("refuses to start when an applied migration file was edited", () => {
    freshDb();
    const dir = join(tempDir(), "m");
    mkdirSync(dir);
    writeFileSync(join(dir, "0001_a.sql"), "create table a (id integer);");
    migrate(db, dir);
    writeFileSync(
      join(dir, "0001_a.sql"),
      "create table a (id integer, x text);",
    );
    expect(() => migrate(db, dir)).toThrow(/changed after it was applied/);
  });

  it("rolls back a failing migration and rejects bad file names", () => {
    freshDb();
    const dir = join(tempDir(), "m");
    mkdirSync(dir);
    writeFileSync(
      join(dir, "0001_bad.sql"),
      "create table b (id integer); select nope from nothing;",
    );
    expect(() => migrate(db, dir)).toThrow();
    expect(
      db.prepare("select name from sqlite_master where name = 'b'").get(),
    ).toBeUndefined();
    const badNames = join(tempDir(), "n");
    mkdirSync(badNames);
    writeFileSync(join(badNames, "oops.sql"), "select 1;");
    expect(() => migrate(db, badNames)).toThrow(/Bad migration file name/);
  });
});
