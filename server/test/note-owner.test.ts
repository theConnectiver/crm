import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { ensureSuperAdmin } from "../src/auth/users.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { defaultMigrationsDir, migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { makeBareApp, tempDir } from "./helpers.ts";

let current: { app?: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app?.close();
  current?.db.close();
  current = undefined;
});

const MIGRATION = "0022_note_owner.sql";

describe("migration numbering", () => {
  it("has no duplicate migration number", () => {
    const numbers = readdirSync(defaultMigrationsDir).map((n) => n.slice(0, 4));
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

/** A database migrated up to 0020, so 0021 can be applied to existing tasks. */
function legacyDb() {
  const dir = tempDir();
  const migrations = join(dir, "m");
  mkdirSync(migrations);
  for (const name of readdirSync(defaultMigrationsDir)) {
    if (name < MIGRATION)
      copyFileSync(join(defaultMigrationsDir, name), join(migrations, name));
  }
  const db = openDatabase(join(dir, "crm.db"));
  migrate(db, migrations);
  current = { db };
  const apply = () => {
    // 0022 and every later migration: ensureSuperAdmin also backfills columns
    // added after 0022 (company note owners, 0062).
    for (const name of readdirSync(defaultMigrationsDir)) {
      if (name >= MIGRATION)
        copyFileSync(join(defaultMigrationsDir, name), join(migrations, name));
    }
    migrate(db, migrations);
  };
  return { db, apply };
}

const seedNotes = (db: Db) => {
  db.exec(`
    insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada');
    insert into deals (name, stage) values ('D', 'lead');
    insert into contact_notes (contact_id, text) values (1, 'Hello');
    insert into deal_notes (deal_id, text) values (1, 'Deal hello');`);
};
const owners = (db: Db) =>
  [
    (db.prepare("select owner_id from contact_notes").get() as any).owner_id,
    (db.prepare("select owner_id from deal_notes").get() as any).owner_id,
  ] as (number | null)[];

describe("migration 0022 (note owner backfill)", () => {
  it("gives every existing note to the super-admin when that user exists", () => {
    const { db, apply } = legacyDb();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('g', 'root@example.test', 'super-admin', 0)",
    ).run();
    seedNotes(db);
    apply();
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(owners(db)).toEqual([root, root]);
  });

  it("is completed at the first login when the super-admin does not exist yet", () => {
    const { db, apply } = legacyDb();
    seedNotes(db);
    apply();
    expect(owners(db)).toEqual([null, null]);
    ensureSuperAdmin(db, { email: "root@example.test", accountId: "g" }, 0);
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(owners(db)).toEqual([root, root]);
  });
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db };
  const add = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
        )
        .run(`acc-${n}`, email, role).lastInsertRowid,
    );
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return {
      id,
      headers: {
        cookie,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const root = add("root", "super-admin");
  const a = add("a", "user");
  const b = add("b", "user");
  db.prepare(
    "insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada')",
  ).run();
  db.prepare("insert into deals (name, stage) values ('D', 'lead')").run();
  const call = (
    who: { headers: Record<string, string> },
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) => app.inject({ method, url, headers: who.headers, payload });
  return { app, db, root, a, b, call };
}

const KINDS = [
  {
    path: "contact_notes",
    base: { contact_id: 1 },
    summary: "contact_notes_summary",
  },
  { path: "deal_notes", base: { deal_id: 1 }, summary: "deal_notes_summary" },
] as const;

describe.each(KINDS)("note owner through the API ($path)", (k) => {
  const url = `/api/${k.path}`;

  it("defaults a new note's owner to the current user", async () => {
    const { a, b, call } = await setup();
    const first = await call(a, "POST", url, { ...k.base, text: "x" });
    expect(first.statusCode).toBe(201);
    expect(first.json().owner_id).toBe(a.id);
    expect((await call(b, "POST", url, k.base)).json().owner_id).toBe(b.id);
  });

  it("round-trips an explicit owner on create and update", async () => {
    const { root, a, b, call } = await setup();
    const created = await call(root, "POST", url, {
      ...k.base,
      owner_id: b.id,
    });
    expect(created.json().owner_id).toBe(b.id);
    const patched = await call(root, "PATCH", `${url}/${created.json().id}`, {
      owner_id: a.id,
    });
    expect(patched.statusCode).toBe(200);
    expect(
      (await call(b, "GET", `${url}/${created.json().id}`)).json().owner_id,
    ).toBe(a.id);
  });

  it("answers 403 when a regular user names someone else as owner, but lets them name themselves", async () => {
    const { a, b, call } = await setup();
    const denied = await call(a, "POST", url, { ...k.base, owner_id: b.id });
    expect(denied.statusCode).toBe(403);
    const own = await call(a, "POST", url, { ...k.base, owner_id: a.id });
    expect(own.statusCode).toBe(201);
    const patch = await call(a, "PATCH", `${url}/${own.json().id}`, {
      owner_id: b.id,
    });
    expect(patch.statusCode).toBe(403);
    expect(
      (await call(a, "GET", `${url}/${own.json().id}`)).json().owner_id,
    ).toBe(a.id);
  });

  it("refuses an unknown owner with a 400, on create and update", async () => {
    const { root, call } = await setup();
    const bad = await call(root, "POST", url, { ...k.base, owner_id: 9999 });
    expect(bad.statusCode).toBe(400);
    const note = await call(root, "POST", url, k.base);
    const patch = await call(root, "PATCH", `${url}/${note.json().id}`, {
      owner_id: 9999,
    });
    expect(patch.statusCode).toBe(400);
  });

  it("refuses unknown fields (closed field list)", async () => {
    const { a, call } = await setup();
    const res = await call(a, "POST", url, { ...k.base, owner: 1 });
    expect(res.statusCode).toBe(400);
  });

  it("shows every note to every user, filters by owner and exposes the author's email", async () => {
    const { db, root, a, b, call } = await setup();
    const table = k.path;
    const col = "contact_id" in k.base ? "contact_id" : "deal_id";
    db.prepare(
      `insert into ${table} (${col}, text, owner_id) values (1, 'Mine', ?), (1, 'Theirs', ?)`,
    ).run(a.id, b.id);
    for (const who of [a, b, root]) {
      expect(((await call(who, "GET", url)).json() as unknown[]).length).toBe(
        2,
      );
    }
    const filtered = await call(b, "GET", `${url}?owner_id=${a.id}`);
    expect((filtered.json() as { text: string }[]).map((r) => r.text)).toEqual([
      "Mine",
    ]);
    const summary = await call(b, "GET", `/api/${k.summary}?owner_id=${a.id}`);
    expect(summary.json()).toMatchObject([
      { text: "Mine", owner_id: a.id, owner_email: "a@example.test" },
    ]);
  });

  it("answers 401 without a session", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const create = await app.inject({ method: "POST", url, payload: k.base });
    expect(create.statusCode).toBe(401);
  });

  it("answers 403 to a read-only token that writes, and gives a token's notes to the super-admin", async () => {
    const { app, root } = await setup();
    const read = app.tokens.create("r", "read");
    const denied = await app.inject({
      method: "POST",
      url,
      payload: k.base,
      headers: { authorization: `Bearer ${read.token}` },
    });
    expect(denied.statusCode).toBe(403);
    const write = app.tokens.create("w", "write");
    const ok = await app.inject({
      method: "POST",
      url,
      payload: k.base,
      headers: { authorization: `Bearer ${write.token}` },
    });
    expect(ok.json().owner_id).toBe(root.id);
  });
});
