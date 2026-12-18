import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { testConfig } from "./helpers.ts";

const IDLE_MINUTES = 30;

let app: FastifyInstance;
let db: Db;
let clock: number;

async function boot(overrides: Record<string, string> = {}) {
  const config = testConfig({
    SESSION_IDLE_MINUTES: String(IDLE_MINUTES),
    ...overrides,
  });
  db = openDatabase(config.databasePath);
  migrate(db);
  app = await buildApp({ config, db, logSink: () => {}, now: () => clock });
}

beforeEach(async () => {
  clock = 1_700_000_000_000;
  await boot();
});
afterEach(async () => {
  await app.close();
  db.close();
});

const cookieOf = (setCookie: unknown, name: string) =>
  [setCookie].flat().find((c) => String(c).startsWith(`${name}=`)) as
    string | undefined;

/** A live session, as a successful `POST /api/auth/login` leaves it. */
const login = () => {
  db.prepare(
    "insert or ignore into users (stalwart_account_id, email, role, created_at) values ('u1', 'a@b.c', 'user', 0)",
  ).run();
  return `__Host-crm_session=${app.sessions.create({ subject: "u1", email: "a@b.c" })}`;
};

const sessionCount = () =>
  (db.prepare("select count(*) n from sessions").get() as { n: number }).n;

describe("removed single sign-on login", () => {
  it.each(["/auth/login", "/auth/callback"])(
    "no longer serves %s",
    async (url) => {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode).toBe(401);
    },
  );

  it("drops the in-flight login table", () => {
    const row = db
      .prepare("select name from sqlite_master where name = ?")
      .get(["oidc", "flows"].join("_"));
    expect(row).toBeUndefined();
  });
});

describe("session lifetime", () => {
  it("requires a session for /auth/session", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/session" });
    expect(res.statusCode).toBe(401);
  });

  it("ends the session after the idle timeout", async () => {
    const cookie = login();
    clock += (IDLE_MINUTES + 1) * 60_000;
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(401);
  });

  it("ends the session after the absolute lifetime even when active", async () => {
    await app.close();
    db.close();
    await boot({ SESSION_MAX_HOURS: "2" });
    const cookie = login();
    let status = 200;
    for (let i = 0; i < 5 && status === 200; i++) {
      clock += 25 * 60_000;
      status = (
        await app.inject({
          method: "GET",
          url: "/auth/session",
          headers: { cookie },
        })
      ).statusCode;
    }
    expect(status).toBe(401);
    expect(sessionCount()).toBe(0);
  });

  it("slides the idle window while the session is used", async () => {
    const cookie = login();
    for (let i = 0; i < 3; i++) {
      clock += (IDLE_MINUTES - 5) * 60_000;
      const res = await app.inject({
        method: "GET",
        url: "/auth/session",
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
    }
  });

  it("logout deletes the session and clears the cookie", async () => {
    const cookie = login();
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie, "sec-fetch-site": "same-origin" },
    });
    expect(out.statusCode).toBe(204);
    expect(cookieOf(out.headers["set-cookie"], "__Host-crm_session")).toMatch(
      /Max-Age=0/,
    );
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(401);
  });

  it("ignores a forged cookie", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie: "__Host-crm_session=forged" },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("GET /auth/session rights", () => {
  it("lists only the entities the role may read", async () => {
    const cookie = login();
    db.prepare(
      "insert into roles (name, permissions, created_at) values ('r', ?, 0)",
    ).run(JSON.stringify({ contacts: { read: "all" } }));
    db.prepare(
      "update users set role_id = (select id from roles where name = 'r') where email = 'a@b.c'",
    ).run();
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(res.json()).toEqual({
      email: "a@b.c",
      // users: every user reads its own row (OWN-2)
      readable: ["contacts", "users", "contacts_summary"],
    });
  });
});
