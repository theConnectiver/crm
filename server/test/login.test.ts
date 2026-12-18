import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { MAX_SESSIONS_PER_USER } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  startFakeAuthServer,
  type FakeAuthServer,
} from "./fixtures/stalwart-auth-server.ts";
import { testConfig } from "./helpers.ts";

const ADMIN = "admin@cosmohpi.com";
const USER = "e.v@mail.theconnective.fr";
const TOTP_USER = "e.m@mail.freshstartnettoyage.com";
const PASSWORD = "correct horse battery staple 9!";
const STRANGER = "not-in-crm@mail.theconnective.fr";
const IDLE_MINUTES = 30;

let stalwart: FakeAuthServer;
let app: FastifyInstance;
let db: Db;
let clock: number;
let logs: string[];

async function boot(
  env: Record<string, string> = {},
  options: {
    canary?: boolean;
    databasePath?: string;
    timeoutMs?: number;
  } = {},
) {
  const config = testConfig({
    STALWART_INTERNAL_URL: stalwart.url,
    STALWART_ADMIN_KEY: "adm-key-0123456789abcdef",
    SESSION_IDLE_MINUTES: String(IDLE_MINUTES),
    ...(options.databasePath ? { DATABASE_PATH: options.databasePath } : {}),
    ...env,
  });
  db = openDatabase(config.databasePath);
  migrate(db);
  db.prepare(
    "insert or ignore into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
  ).run("acc-v", USER);
  db.prepare(
    "insert or ignore into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
  ).run("acc-m", TOTP_USER);
  app = await buildApp({
    config,
    db,
    logSink: (l) => logs.push(l),
    now: () => clock,
    loginCanary: options.canary ?? false,
    loginTimeoutMs: options.timeoutMs,
  });
  return config;
}

async function shutdown() {
  await app.close();
  db.close();
}

beforeEach(async () => {
  clock = 1_700_000_000_000;
  logs = [];
  stalwart = await startFakeAuthServer({
    [ADMIN]: { password: PASSWORD },
    [USER]: { password: PASSWORD, success: "authenticated" },
    [TOTP_USER]: { password: PASSWORD, totp: "123456", success: "redirect" },
    [STRANGER]: { password: PASSWORD },
  });
  await boot();
});
afterEach(async () => {
  await shutdown();
  await stalwart.close();
});

const login = (
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: body,
    headers,
  });
const sessionCookie = (res: { headers: Record<string, unknown> }) =>
  [res.headers["set-cookie"]]
    .flat()
    .find((c) => String(c).startsWith("__Host-crm_session=")) as
    string | undefined;

describe("login with a fixture Stalwart", () => {
  it("logs in a valid user and sets a strict session cookie", async () => {
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ email: USER, role: "user" });
    const cookie = sessionCookie(res)!;
    expect(cookie).toMatch(/^__Host-crm_session=\S+;/);
    for (const flag of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) {
      expect(cookie).toContain(flag);
    }
    expect(cookie).toContain(`Max-Age=${IDLE_MINUTES * 60}`);
    const session = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie: cookie.split(";")[0]! },
    });
    expect(session.json()).toEqual({
      email: USER,
      readable: [
        "companies",
        "contacts",
        "contact_notes",
        "deals",
        "deal_notes",
        "tasks",
        "users",
        "contact_notes_summary",
        "deal_notes_summary",
        "companies_summary",
        "contacts_summary",
      ],
    });
  });

  it("treats the email case-insensitively", async () => {
    const res = await login({ email: USER.toUpperCase(), password: PASSWORD });
    expect(res.statusCode).toBe(200);
  });

  it("keeps the sign-in's user agent with the session and lists it as a device", async () => {
    const res = await login(
      { email: USER, password: PASSWORD },
      {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
      },
    );
    const cookie = sessionCookie(res)!.split(";")[0]!;
    const list = await app.inject({
      method: "GET",
      url: "/api/settings/sessions",
      headers: { cookie },
    });
    const current = (
      list.json().sessions as {
        current: boolean;
        device: string | null;
        browser: string | null;
      }[]
    ).find((s) => s.current);
    expect(current).toMatchObject({ device: "Mac", browser: "Firefox" });
  });

  it("gives the super admin role from configuration", async () => {
    const res = await login({ email: ADMIN, password: PASSWORD });
    expect(res.json()).toEqual({ email: ADMIN, role: "super-admin" });
  });

  it("takes the super admin from SUPER_ADMIN_EMAIL and demotes the previous one", async () => {
    const path = testConfig().databasePath;
    await shutdown();
    await boot({}, { databasePath: path });
    await login({ email: ADMIN, password: PASSWORD });
    await shutdown();
    await boot({ SUPER_ADMIN_EMAIL: USER }, { databasePath: path });
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.json()).toMatchObject({ role: "super-admin" });
    const old = await login({ email: ADMIN, password: PASSWORD });
    expect(old.json()).toMatchObject({ role: "user" });
  });

  it("answers 401 for a wrong password and sets no session", async () => {
    const res = await login({ email: USER, password: "nope" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "invalid_credentials" });
    expect(sessionCookie(res)).toBeUndefined();
  });

  it("answers 401 for an unknown account and creates nothing", async () => {
    const before = db.prepare("select count(*) as n from users").get();
    const res = await login({ email: "ghost@nowhere.test", password: "x" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "invalid_credentials" });
    expect(db.prepare("select count(*) as n from users").get()).toEqual(before);
  });

  it("answers 401 for a Stalwart account that has no CRM user, and creates nothing", async () => {
    const res = await login({ email: STRANGER, password: PASSWORD });
    expect(res.statusCode).toBe(401);
    expect(sessionCookie(res)).toBeUndefined();
    expect(
      db.prepare("select 1 from users where email = ?").get(STRANGER),
    ).toBeUndefined();
  });

  it("asks for the TOTP code, then logs in with it", async () => {
    const first = await login({ email: TOTP_USER, password: PASSWORD });
    expect(first.statusCode).toBe(401);
    expect(first.json()).toMatchObject({ code: "totp_required" });
    expect(sessionCookie(first)).toBeUndefined();
    const second = await login({
      email: TOTP_USER,
      password: PASSWORD,
      totp: "123456",
    });
    expect(second.statusCode).toBe(200);
    expect(sessionCookie(second)).toBeDefined();
  });

  it("answers 401 for a wrong TOTP code", async () => {
    const res = await login({
      email: TOTP_USER,
      password: PASSWORD,
      totp: "000000",
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: "invalid_credentials" });
    expect(sessionCookie(res)).toBeUndefined();
  });

  it("answers 503 and no session when Stalwart is down", async () => {
    await stalwart.close();
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(sessionCookie(res)).toBeUndefined();
    stalwart = await startFakeAuthServer({});
  });

  it("answers 503 when Stalwart answers something unusable", async () => {
    stalwart.force(500, "boom");
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(sessionCookie(res)).toBeUndefined();
  });

  const check = (cookie: string) =>
    app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie: cookie.split(";")[0]! },
    });
  const signIn = async () =>
    sessionCookie(await login({ email: USER, password: PASSWORD }))!;

  it("keeps two sign-ins of the same user valid", async () => {
    const phone = await signIn();
    const computer = await signIn();
    expect((await check(phone)).statusCode).toBe(200);
    expect((await check(computer)).statusCode).toBe(200);
  });

  it("closes the oldest session once the cap is reached", async () => {
    const cookies: string[] = [];
    for (let i = 0; i < MAX_SESSIONS_PER_USER; i++)
      cookies.push(await signIn());
    for (const c of cookies) expect((await check(c)).statusCode).toBe(200);
    clock += 16 * 60_000; // past the sign-in attempt window, inside the idle timeout
    const extra = await signIn();
    expect(extra).toBeDefined();
    expect((await check(cookies[0]!)).statusCode).toBe(401);
    for (const c of [...cookies.slice(1), extra]) {
      expect((await check(c)).statusCode).toBe(200);
    }
    expect(
      (
        db
          .prepare("select count(*) n from sessions where subject = 'acc-v'")
          .get() as { n: number }
      ).n,
    ).toBe(MAX_SESSIONS_PER_USER);
  });

  it("revoking one session leaves the other valid", async () => {
    const phone = await signIn();
    const computer = await signIn();
    const list = await app.inject({
      method: "GET",
      url: "/api/settings/sessions",
      headers: { cookie: computer.split(";")[0]! },
    });
    const other = (
      list.json().sessions as { id: string; current: boolean }[]
    ).find((s) => !s.current)!;
    const del = await app.inject({
      method: "DELETE",
      url: `/api/settings/sessions/${other.id}`,
      headers: {
        cookie: computer.split(";")[0]!,
        "sec-fetch-site": "same-origin",
      },
    });
    expect(del.statusCode).toBe(204);
    expect((await check(phone)).statusCode).toBe(401);
    expect((await check(computer)).statusCode).toBe(200);
  });

  it("never writes a session token to the logs", async () => {
    const cookie = await signIn();
    await signIn();
    const token = cookie.split(";")[0]!.split("=")[1]!;
    expect(logs.join("\n")).not.toContain(token);
  });

  it("logs out", async () => {
    const cookie = sessionCookie(
      await login({ email: USER, password: PASSWORD }),
    )!.split(";")[0]!;
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie, "sec-fetch-site": "same-origin" },
    });
    expect(out.statusCode).toBe(204);
    const after = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(after.statusCode).toBe(401);
  });

  it("ends the session after the idle timeout", async () => {
    const cookie = sessionCookie(
      await login({ email: USER, password: PASSWORD }),
    )!.split(";")[0]!;
    clock += (IDLE_MINUTES + 1) * 60_000;
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(res.statusCode).toBe(401);
  });

  it("never logs or stores the password or the code", async () => {
    const secret = "S3cr3t-Pa55word-marker";
    await login({ email: TOTP_USER, password: secret });
    await login({ email: TOTP_USER, password: PASSWORD, totp: "123456" });
    await login({ email: USER, password: secret });
    await login({ email: USER });
    expect(logs.join("\n")).not.toContain(secret);
    expect(logs.join("\n")).not.toContain("123456");
    // Error answers (400 bad body, 401, 503) never echo the secrets either.
    const bodies = [
      (await login({ email: USER, password: secret, totp: "654321" })).body,
      (await login({ password: secret })).body,
      (await login({ email: TOTP_USER, password: secret })).body,
    ];
    stalwart.force(500);
    bodies.push((await login({ email: USER, password: secret })).body);
    for (const body of bodies) {
      expect(body).not.toContain(secret);
      expect(body).not.toContain("654321");
    }
    const dump = JSON.stringify(
      ["users", "sessions", "stalwart_auth_attempts"].map((t) =>
        db.prepare(`select * from ${t}`).all(),
      ),
    );
    expect(dump).not.toContain(secret);
    expect(dump).not.toContain(PASSWORD);
  });
});

describe("the five Stalwart answers", () => {
  const cases: [string, boolean][] = [
    ["authenticated", true],
    ["redirect", true],
    ["consentRequired", true],
    ["mfaRequired", false],
    ["failure", false],
  ];
  it.each(cases)("%s logs in: %s", async (type, ok) => {
    stalwart.answerAlways(type);
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(ok ? 200 : 401);
  });

  it("treats an unknown answer type as a failure", async () => {
    stalwart.answerAlways("somethingNew");
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(401);
  });

  it("sends a registered-client query with PKCE, state and nonce", async () => {
    await login({ email: USER, password: PASSWORD });
    const body = stalwart.requests[0]!.body;
    expect(body).toMatchObject({
      type: "authCode",
      accountName: USER,
      accountSecret: PASSWORD,
    });
    const query = new URLSearchParams(String(body.query));
    expect(query.get("client_id")).toBe("crm-login");
    expect(query.get("redirect_uri")).toBe("http://127.0.0.1:9/crm-login");
    expect(query.get("code_challenge_method")).toBe("S256");
    for (const key of ["code_challenge", "state", "nonce"]) {
      expect(query.get(key)?.length).toBeGreaterThan(10);
    }
  });
});

describe("rate limit", () => {
  it("blocks the 11th attempt on the same account", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await login(
        { email: USER, password: "nope" },
        {
          "x-forwarded-for": "ignored",
        },
      );
      expect(res.statusCode).toBe(401);
    }
    const eleventh = await login({ email: USER, password: PASSWORD });
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.headers["retry-after"]).toBeDefined();
    expect(sessionCookie(eleventh)).toBeUndefined();
  });

  it("blocks the 11th attempt from the same address across accounts", async () => {
    for (let i = 0; i < 10; i++) {
      await login({ email: `user${i}@mail.test`, password: "nope" });
    }
    const res = await login({ email: "another@mail.test", password: "nope" });
    expect(res.statusCode).toBe(429);
  });

  it("still accepts the right password after 4 successes and 9 failures", async () => {
    for (let i = 0; i < 4; i++) {
      expect(
        (await login({ email: USER, password: PASSWORD })).statusCode,
      ).toBe(200);
    }
    for (let i = 0; i < 9; i++) {
      await login({ email: USER, password: "nope" });
    }
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      200,
    );
  });

  it("does not count successes and does not reset failures on success", async () => {
    for (let i = 0; i < 9; i++) {
      await login({ email: USER, password: "nope" });
    }
    // A success neither counts nor hands back guesses.
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      200,
    );
    expect((await login({ email: USER, password: "nope" })).statusCode).toBe(
      401,
    );
    // 10 failures: blocked, even for the right password.
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      429,
    );
  });

  it("lets at most 10 concurrent wrong guesses reach Stalwart", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        login({ email: USER, password: "nope" }),
      ),
    );
    expect(stalwart.requests.length).toBeLessThanOrEqual(10);
    expect(results.filter((r) => r.statusCode === 429).length).toBe(10);
  });

  it("does not call Stalwart for a blocked attempt", async () => {
    for (let i = 0; i < 10; i++) {
      await login({ email: USER, password: "nope" });
    }
    const calls = stalwart.requests.length;
    await login({ email: USER, password: PASSWORD });
    expect(stalwart.requests.length).toBe(calls);
  });
});

describe("failure budget toward Stalwart", () => {
  const CAP = 5;
  beforeEach(async () => {
    await shutdown();
    await boot({ STALWART_AUTH_FAILURE_CAP: String(CAP) });
  });
  // Distinct addresses and accounts keep the rate limit out of the way.
  const fail = (i: number) =>
    login({ email: `x${i}@mail.test`, password: "nope" });

  it("answers 503 and does not call Stalwart once the cap is reached", async () => {
    for (let i = 0; i < CAP; i++) expect((await fail(i)).statusCode).toBe(401);
    const calls = stalwart.requests.length;
    expect(calls).toBe(CAP);
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: "failure_budget_exhausted" });
    expect(res.json().message).toMatch(/paused/i);
    expect(stalwart.requests.length).toBe(calls);
    expect(logs.join("\n")).toContain("stalwart_auth_budget_exhausted");
  });

  it("counts an unknown account as a failure", async () => {
    await login({ email: "ghost@nowhere.test", password: "x" });
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 1 });
  });

  it("does not count successful logins, nor a TOTP prompt", async () => {
    for (let i = 0; i < CAP + 2; i++) {
      await login({ email: USER, password: PASSWORD });
    }
    await login({ email: TOTP_USER, password: PASSWORD });
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 0 });
  });

  it("counts a wrong TOTP code as a failure", async () => {
    await login({ email: TOTP_USER, password: PASSWORD, totp: "000000" });
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 1 });
  });

  it("does not count Stalwart being unreachable (connection refused)", async () => {
    await stalwart.close();
    await login({ email: USER, password: PASSWORD });
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 0 });
    stalwart = await startFakeAuthServer({});
  });

  it("survives a restart", async () => {
    for (let i = 0; i < CAP; i++) await fail(i);
    const path = app.hasDecorator("sessions")
      ? (db.pragma("database_list") as { file: string }[])[0]!.file
      : "";
    await shutdown();
    await boot(
      { STALWART_AUTH_FAILURE_CAP: String(CAP) },
      { databasePath: path },
    );
    const calls = stalwart.requests.length;
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(stalwart.requests.length).toBe(calls);
  });

  it("frees the budget as failures leave the 24 h window", async () => {
    for (let i = 0; i < CAP; i++) await fail(i);
    clock += 24 * 3_600_000 + 1;
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(200);
  });

  it("cannot be overshot by concurrent attempts", async () => {
    const results = await Promise.all(
      Array.from({ length: CAP + 3 }, (_, i) => fail(i)),
    );
    expect(stalwart.requests.length).toBe(CAP);
    expect(results.filter((r) => r.statusCode === 503).length).toBe(3);
  });
});

describe("slot kept or freed by where the failure happens", () => {
  const CAP = 5;
  const attempts = () =>
    (
      db.prepare("select count(*) as n from stalwart_auth_attempts").get() as {
        n: number;
      }
    ).n;
  beforeEach(async () => {
    await shutdown();
    await boot({ STALWART_AUTH_FAILURE_CAP: String(CAP) }, { timeoutMs: 100 });
  });

  it("frees the slot when the connection is refused (nothing sent)", async () => {
    await stalwart.close();
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(attempts()).toBe(0);
    stalwart = await startFakeAuthServer({});
  });

  it("keeps the slot on a timeout", async () => {
    stalwart.force(-1);
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      503,
    );
    expect(attempts()).toBe(1);
  });

  it("keeps the slot on a status other than 200", async () => {
    stalwart.force(500);
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      503,
    );
    expect(attempts()).toBe(1);
  });

  it("keeps the slot on an unreadable body", async () => {
    stalwart.force(200, "<html>");
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      503,
    );
    expect(attempts()).toBe(1);
  });

  it("keeps the slot when the connection is cut after the send", async () => {
    stalwart.force(0);
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      503,
    );
    expect(attempts()).toBe(1);
  });

  it("frees the canary slot only when nothing was sent", async () => {
    await shutdown();
    await stalwart.close();
    await boot({}, { canary: true });
    await app.ready();
    expect(attempts()).toBe(0);
    await shutdown();
    stalwart = await startFakeAuthServer({});
    stalwart.force(500);
    await boot({}, { canary: true });
    await app.ready();
    expect(attempts()).toBe(1);
  });
});

describe("startup canary", () => {
  async function bootWithCanary() {
    await shutdown();
    await boot({}, { canary: true });
    await app.ready();
  }

  it("keeps login open when a wrong password answers failure, and counts one failure", async () => {
    await bootWithCanary();
    expect(stalwart.requests).toHaveLength(1);
    expect(String(stalwart.requests[0]!.body.accountName)).toMatch(
      /@canary\.invalid$/,
    );
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      200,
    );
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 1 });
  });

  it("sends one call for two quick starts and counts it once", async () => {
    const path = (db.pragma("database_list") as { file: string }[])[0]!.file;
    await shutdown();
    await boot({}, { canary: true, databasePath: path });
    await app.ready();
    await shutdown();
    clock += 60_000;
    await boot({}, { canary: true, databasePath: path });
    await app.ready();
    expect(stalwart.requests).toHaveLength(1);
    expect(
      db.prepare("select count(*) as n from stalwart_auth_attempts").get(),
    ).toEqual({ n: 1 });
  });

  it("reuses a rejected result for six hours, then runs again", async () => {
    stalwart.answerAlways("consentRequired");
    const path = (db.pragma("database_list") as { file: string }[])[0]!.file;
    await shutdown();
    await boot({}, { canary: true, databasePath: path });
    await app.ready();
    await shutdown();
    await boot({}, { canary: true, databasePath: path });
    await app.ready();
    expect(stalwart.requests).toHaveLength(1);
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      503,
    );
    await shutdown();
    stalwart.answerAlways(undefined);
    clock += 6 * 3_600_000 + 1;
    await boot({}, { canary: true, databasePath: path });
    await app.ready();
    expect(stalwart.requests).toHaveLength(2);
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      200,
    );
  });

  it("stops logins when the endpoint no longer answers failure", async () => {
    stalwart.answerAlways("consentRequired");
    await bootWithCanary();
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
    expect(logs.join("\n")).toContain("stalwart_login_canary_failed");
    expect(stalwart.requests).toHaveLength(1);
  });

  it("does not stop logins when Stalwart is merely unreachable", async () => {
    stalwart.force(500);
    await bootWithCanary();
    expect(logs.join("\n")).toContain("stalwart_login_canary_unreachable");
    expect((await login({ email: USER, password: PASSWORD })).statusCode).toBe(
      200,
    );
  });
});

describe("configuration", () => {
  it("answers 503 when the internal Stalwart URL is not configured", async () => {
    await shutdown();
    await boot({ STALWART_INTERNAL_URL: "", STALWART_ADMIN_KEY: "" });
    const res = await login({ email: USER, password: PASSWORD });
    expect(res.statusCode).toBe(503);
  });
});
