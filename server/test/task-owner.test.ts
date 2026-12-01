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

const MIGRATION = "0021_task_owner.sql";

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
    // 0021 and every later migration: ensureSuperAdmin also backfills columns
    // added after 0021 (note owners, 0022).
    for (const name of readdirSync(defaultMigrationsDir)) {
      if (name >= MIGRATION)
        copyFileSync(join(defaultMigrationsDir, name), join(migrations, name));
    }
    migrate(db, migrations);
  };
  return { db, apply };
}

const seedTask = (db: Db) => {
  db.exec(`
    insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada');
    insert into tasks (contact_id, text) values (1, 'Call back');`);
};
const taskOwner = (db: Db) =>
  (
    db.prepare("select owner_id from tasks").get() as {
      owner_id: number | null;
    }
  ).owner_id;

describe("migration 0021 (task owner backfill)", () => {
  it("gives every existing task to the super-admin when that user exists", () => {
    const { db, apply } = legacyDb();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('g', 'root@example.test', 'super-admin', 0)",
    ).run();
    seedTask(db);
    apply();
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(taskOwner(db)).toBe(root);
  });

  it("is completed at the first login when the super-admin does not exist yet", () => {
    const { db, apply } = legacyDb();
    seedTask(db);
    apply();
    expect(taskOwner(db)).toBeNull();
    ensureSuperAdmin(db, { email: "root@example.test", accountId: "g" }, 0);
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(taskOwner(db)).toBe(root);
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
  const call = (
    who: { headers: Record<string, string> },
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) => app.inject({ method, url, headers: who.headers, payload });
  return { app, db, root, a, b, call };
}

describe("task owner through the API", () => {
  it("defaults a new task's owner to the current user", async () => {
    const { a, b, call } = await setup();
    const first = await call(a, "POST", "/api/tasks", { contact_id: 1 });
    expect(first.statusCode).toBe(201);
    expect(first.json().owner_id).toBe(a.id);
    const second = await call(b, "POST", "/api/tasks", { contact_id: 1 });
    expect(second.json().owner_id).toBe(b.id);
  });

  it("round-trips an owner chosen by the super-admin, on create and update", async () => {
    const { root, a, b, call } = await setup();
    const created = await call(root, "POST", "/api/tasks", {
      contact_id: 1,
      text: "Call",
      owner_id: b.id,
    });
    expect(created.json().owner_id).toBe(b.id);
    const patched = await call(
      root,
      "PATCH",
      `/api/tasks/${created.json().id}`,
      { owner_id: a.id },
    );
    expect(patched.statusCode).toBe(200);
    const read = await call(b, "GET", `/api/tasks/${created.json().id}`);
    expect(read.json()).toMatchObject({ owner_id: a.id, text: "Call" });
  });

  it("answers 403 when a regular user assigns a task to someone else, but lets them name themselves", async () => {
    const { a, b, call } = await setup();
    const denied = await call(a, "POST", "/api/tasks", {
      contact_id: 1,
      owner_id: b.id,
    });
    expect(denied.statusCode).toBe(403);
    const own = await call(a, "POST", "/api/tasks", {
      contact_id: 1,
      owner_id: a.id,
    });
    expect(own.statusCode).toBe(201);
    const patch = await call(a, "PATCH", `/api/tasks/${own.json().id}`, {
      owner_id: b.id,
    });
    expect(patch.statusCode).toBe(403);
    expect(
      (await call(a, "GET", `/api/tasks/${own.json().id}`)).json().owner_id,
    ).toBe(a.id);
  });

  it("refuses an unknown owner with a 400, on create and update", async () => {
    const { root: a, call } = await setup();
    const bad = await call(a, "POST", "/api/tasks", {
      contact_id: 1,
      owner_id: 9999,
    });
    expect(bad.statusCode).toBe(400);
    const task = await call(a, "POST", "/api/tasks", { contact_id: 1 });
    const patch = await call(a, "PATCH", `/api/tasks/${task.json().id}`, {
      owner_id: 9999,
    });
    expect(patch.statusCode).toBe(400);
  });

  it("refuses unknown fields (closed field list)", async () => {
    const { a, call } = await setup();
    const res = await call(a, "POST", "/api/tasks", {
      contact_id: 1,
      owner: 1,
    });
    expect(res.statusCode).toBe(400);
  });

  it("shows every task to every user and filters by owner on request", async () => {
    const { db, root, a, b, call } = await setup();
    db.prepare(
      "insert into tasks (contact_id, text, owner_id) values (1, 'Mine', ?), (1, 'Theirs', ?)",
    ).run(a.id, b.id);
    for (const who of [a, b, root]) {
      const all = await call(who, "GET", "/api/tasks");
      expect((all.json() as unknown[]).length).toBe(2);
    }
    const filtered = await call(b, "GET", `/api/tasks?owner_id=${a.id}`);
    expect((filtered.json() as { text: string }[]).map((r) => r.text)).toEqual([
      "Mine",
    ]);
  });

  it("answers 401 without a session", async () => {
    const { app } = await setup();
    const list = await app.inject({ method: "GET", url: "/api/tasks" });
    expect(list.statusCode).toBe(401);
    const create = await app.inject({
      method: "POST",
      url: "/api/tasks",
      payload: { contact_id: 1 },
    });
    expect(create.statusCode).toBe(401);
  });

  it("answers 403 to a read-only API token that writes, and gives its tasks to the super-admin", async () => {
    const { app, root } = await setup();
    const read = app.tokens.create("r", "read");
    const denied = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${read.token}` },
      payload: { contact_id: 1 },
    });
    expect(denied.statusCode).toBe(403);
    const write = app.tokens.create("w", "write");
    const ok = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: { authorization: `Bearer ${write.token}` },
      payload: { contact_id: 1 },
    });
    expect(ok.json().owner_id).toBe(root.id);
  });
});
