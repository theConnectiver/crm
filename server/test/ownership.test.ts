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

/** A database migrated up to 0014, so 0015 can be applied to existing rows. */
function legacyDb() {
  const dir = tempDir();
  const migrations = join(dir, "m");
  mkdirSync(migrations);
  for (const name of readdirSync(defaultMigrationsDir)) {
    if (name < "0015")
      copyFileSync(join(defaultMigrationsDir, name), join(migrations, name));
  }
  const db = openDatabase(join(dir, "crm.db"));
  migrate(db, migrations);
  current = { db };
  const applyOwnership = () => {
    copyFileSync(
      join(defaultMigrationsDir, "0015_ownership.sql"),
      join(migrations, "0015_ownership.sql"),
    );
    migrate(db, migrations);
  };
  return { db, applyOwnership };
}

const seedRows = (db: Db) => {
  db.exec(`
    insert into companies (name) values ('Acme');
    insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada');
    insert into deals (name, stage) values ('Big deal', 'opportunity');`);
};
const owners = (db: Db) =>
  ["companies", "contact_refs", "deals"].map(
    (t) =>
      (
        db.prepare(`select owner_id from ${t}`).get() as {
          owner_id: number | null;
        }
      ).owner_id,
  );

describe("migration 0015 (ownership backfill)", () => {
  it("gives every existing row to the super-admin when that user exists", () => {
    const { db, applyOwnership } = legacyDb();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('g', 'root@example.test', 'super-admin', 0)",
    ).run();
    seedRows(db);
    applyOwnership();
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(owners(db)).toEqual([root, root, root]);
  });

  it("is completed at the first login when the super-admin does not exist yet", () => {
    const { db, applyOwnership } = legacyDb();
    seedRows(db);
    applyOwnership();
    expect(owners(db)).toEqual([null, null, null]);
    ensureSuperAdmin(db, { email: "root@example.test", accountId: "g" }, 0);
    ensureSuperAdmin(db, { email: "root@example.test", accountId: "g" }, 1);
    const root = (db.prepare("select id from users").get() as { id: number })
      .id;
    expect(owners(db)).toEqual([root, root, root]);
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
  const call = (
    who: { headers: Record<string, string> },
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: object,
  ) => app.inject({ method, url, headers: who.headers, payload });
  return { app, db, root, a, b, call };
}

describe("ownership through the API", () => {
  it("shows everything to every user by default and filters by owner on request", async () => {
    const { db, root, a, b, call } = await setup();
    db.prepare(
      "insert into companies (name, owner_id) values ('Mine', ?), ('Theirs', ?)",
    ).run(a.id, b.id);
    for (const who of [a, b, root]) {
      const all = await call(who, "GET", "/api/companies");
      expect((all.json() as unknown[]).length).toBe(2);
    }
    const mine = await call(b, "GET", `/api/companies?owner_id=${a.id}`);
    expect((mine.json() as { name: string }[]).map((r) => r.name)).toEqual([
      "Mine",
    ]);
    const summary = await call(
      b,
      "GET",
      `/api/companies_summary?owner_id=${b.id}`,
    );
    expect(summary.json()).toMatchObject([
      { name: "Theirs", owner_email: "b@example.test" },
    ]);
  });

  it("defaults a new record's owner to the current user", async () => {
    const { a, b, call } = await setup();
    const company = await call(a, "POST", "/api/companies", { name: "Acme" });
    expect(company.statusCode).toBe(201);
    expect(company.json().owner_id).toBe(a.id);
    const deal = await call(b, "POST", "/api/deals", {
      name: "D",
      stage: "lead",
    });
    expect(deal.json().owner_id).toBe(b.id);
  });

  it("accepts a valid owner chosen in the picker and refuses an unknown user", async () => {
    const { a, b, call } = await setup();
    const chosen = await call(a, "POST", "/api/companies", {
      name: "Acme",
      owner_id: b.id,
    });
    expect(chosen.json().owner_id).toBe(b.id);
    const bad = await call(a, "POST", "/api/companies", {
      name: "X",
      owner_id: 9999,
    });
    expect(bad.statusCode).toBe(400);
    const patch = await call(a, "PATCH", `/api/companies/${chosen.json().id}`, {
      owner_id: 9999,
    });
    expect(patch.statusCode).toBe(400);
  });

  it("gives an API token's records to the super-admin", async () => {
    const { app, root } = await setup();
    const { token } = app.tokens.create("t", "write");
    const res = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: { authorization: `Bearer ${token}` },
      payload: { name: "Via token" },
    });
    expect(res.json().owner_id).toBe(root.id);
  });

  it("flags a contact without organization as a draft and still lists it", async () => {
    const { db, a, call } = await setup();
    const org = await call(a, "POST", "/api/organizations", {
      name: "Initech",
    });
    expect(org.statusCode).toBe(201);
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name, organization_id) values ('c1', 'Ada', ?), ('c2', 'Bob', null)",
    ).run(org.json().id);
    const list = await call(
      a,
      "GET",
      "/api/contacts_summary?order=first_name.asc",
    );
    expect(list.json()).toMatchObject([
      { first_name: "Ada", is_draft: 0, organization_name: "Initech" },
      { first_name: "Bob", is_draft: 1, organization_name: null },
    ]);
    const drafts = await call(a, "GET", "/api/contacts_summary?is_draft=1");
    expect((drafts.json() as unknown[]).length).toBe(1);
  });

  it("lets a contact's owner and organization change but keeps card fields read-only", async () => {
    const { db, a, b, call } = await setup();
    const org = (
      await call(a, "POST", "/api/organizations", { name: "Initech" })
    ).json();
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada')",
    ).run();
    const ok = await call(a, "PATCH", "/api/contacts/1", {
      owner_id: b.id,
      organization_id: org.id,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({
      owner_id: b.id,
      organization_id: org.id,
    });
    const card = await call(a, "PATCH", "/api/contacts/1", {
      first_name: "Eve",
    });
    expect(card.statusCode).toBe(405);
  });

  it("gives a card synced from Stalwart to the super-admin", async () => {
    const { db, root } = await setup();
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name) values ('c9', 'Sync')",
    ).run();
    expect(
      (
        db.prepare("select owner_id from contact_refs").get() as {
          owner_id: number;
        }
      ).owner_id,
    ).toBe(root.id);
  });

  it("detaches records when their organization is deleted", async () => {
    const { a, call } = await setup();
    const org = (
      await call(a, "POST", "/api/organizations", { name: "Initech" })
    ).json();
    const company = (
      await call(a, "POST", "/api/companies", {
        name: "Acme",
        organization_id: org.id,
      })
    ).json();
    expect(
      (await call(a, "DELETE", `/api/organizations/${org.id}`)).statusCode,
    ).toBe(200);
    const after = await call(a, "GET", `/api/companies/${company.id}`);
    expect(after.json().organization_id).toBeNull();
  });

  it("lists users without their Stalwart account id", async () => {
    const { a, call } = await setup();
    const res = await call(a, "GET", "/api/users");
    expect(res.statusCode).toBe(200);
    expect(Object.keys((res.json() as object[])[0]!).sort()).toEqual([
      "email",
      "id",
      "role",
    ]);
  });
});
