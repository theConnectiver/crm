import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  CLIENT_ID,
  startFakeProvider,
  type FakeProvider,
} from "./fake-oidc.ts";
import { testConfig } from "./helpers.ts";

const REDIRECT = "http://crm.test/auth/callback";
const IDLE_MINUTES = 30;

let provider: FakeProvider;
let app: FastifyInstance;
let db: Db;
let clock: number;
let logs: string[];

async function boot(overrides: Record<string, string> = {}) {
  const config = testConfig({
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_ID: CLIENT_ID,
    OIDC_REDIRECT_URI: REDIRECT,
    EGRESS_ALLOWED_HOSTS: "127.0.0.1",
    SESSION_IDLE_MINUTES: String(IDLE_MINUTES),
    ...overrides,
  });
  db = openDatabase(config.databasePath);
  migrate(db);
  app = await buildApp({
    config,
    db,
    logSink: (l) => logs.push(l),
    now: () => clock,
  });
}

beforeEach(async () => {
  clock = 1_700_000_000_000;
  logs = [];
  provider = await startFakeProvider();
  await boot();
});
afterEach(async () => {
  await app.close();
  db.close();
  await provider.close();
});

const cookieOf = (setCookie: unknown, name: string) =>
  [setCookie].flat().find((c) => String(c).startsWith(`${name}=`)) as
    string | undefined;
const pair = (cookie: string) => cookie.split(";")[0]!;

/** Run /auth/login as a browser would; returns what the callback needs. */
async function startLogin() {
  const res = await app.inject({ method: "GET", url: "/auth/login" });
  expect(res.statusCode).toBe(302);
  const location = res.headers.location as string;
  const { code, state } = provider.authorize(location);
  const flowCookie = pair(
    cookieOf(res.headers["set-cookie"], "__Host-crm_login")!,
  );
  return { location, code, state, flowCookie };
}

const callback = (q: { code: string; state: string }, cookie?: string) =>
  app.inject({
    method: "GET",
    url: `/auth/callback?code=${q.code}&state=${q.state}`,
    headers: cookie ? { cookie } : {},
  });

async function login() {
  const flow = await startLogin();
  const res = await callback(flow, flow.flowCookie);
  expect(res.statusCode).toBe(302);
  return pair(cookieOf(res.headers["set-cookie"], "__Host-crm_session")!);
}

const sessionCount = () =>
  (db.prepare("select count(*) n from sessions").get() as { n: number }).n;

describe("login with the admin identity", () => {
  it("redirects to the provider with PKCE, state and nonce", async () => {
    const { location } = await startLogin();
    const url = new URL(location);
    expect(url.origin).toBe(provider.issuer);
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("nonce")).toBeTruthy();
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
  });

  it("opens a session whose cookie is HttpOnly, Secure and SameSite=Strict", async () => {
    const flow = await startLogin();
    const res = await callback(flow, flow.flowCookie);

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/");
    const cookie = cookieOf(res.headers["set-cookie"], "__Host-crm_session")!;
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; Secure/);
    expect(cookie).toMatch(/; SameSite=Strict/);
    expect(cookie).toMatch(/; Path=\//);
    expect(cookie).not.toMatch(/Domain=/);
    expect(cookie).toMatch(`Max-Age=${IDLE_MINUTES * 60}`);
    const me = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie: pair(cookie) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual({ email: "admin@cosmohpi.com" });
  });

  it("accepts the admin when the provider sends no accountId", async () => {
    expect(await login()).toBeTruthy();
  });

  it("accepts a verified email", async () => {
    provider.state.plan = { emailVerified: true };
    expect(await login()).toBeTruthy();
  });

  it("accepts the admin when the provider exposes accountId g", async () => {
    provider.state.plan = { accountId: "g" };
    expect(await login()).toBeTruthy();
  });

  it("stores only a digest of the session token", async () => {
    const cookie = await login();
    const token = cookie.split("=")[1]!;
    const rows = JSON.stringify(db.prepare("select * from sessions").all());
    expect(rows).not.toContain(token);
  });

  it("sends the PKCE verifier and no client secret when none is configured", async () => {
    await login();
    expect(provider.state.lastTokenRequest?.get("code_verifier")).toBeTruthy();
  });

  it("keeps the one-time code and state out of the logs", async () => {
    const flow = await startLogin();
    await callback(flow, flow.flowCookie);
    const all = logs.join("\n");
    expect(all).not.toContain(flow.code);
    expect(all).not.toContain(flow.state);
  });
});

describe("rejected logins create no session", () => {
  it("answers 403 for another identity", async () => {
    provider.state.plan = { email: "someone@else.com" };
    const flow = await startLogin();
    const res = await callback(flow, flow.flowCookie);
    expect(res.statusCode).toBe(403);
    expect(
      cookieOf(res.headers["set-cookie"], "__Host-crm_session"),
    ).toBeUndefined();
    expect(sessionCount()).toBe(0);
  });

  it("answers 403 when the account id is not g", async () => {
    provider.state.plan = { accountId: "h" };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    expect(sessionCount()).toBe(0);
  });

  it("answers 403 when the sub is not the configured admin sub", async () => {
    provider.state.plan = { sub: "another-sub" };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    expect(sessionCount()).toBe(0);
  });

  it("answers 403 when the email is flagged unverified", async () => {
    provider.state.plan = { emailVerified: false };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    expect(sessionCount()).toBe(0);
  });

  it("answers 403 for everyone when no admin sub is configured (tests only)", async () => {
    await app.close();
    db.close();
    await boot({ OIDC_ADMIN_SUB: "" });
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
  });

  it.each([
    ["issuer", { issuer: "http://evil.example" }],
    ["audience", { audience: "another-client" }],
    ["nonce", { nonce: "forged-nonce" }],
    ["expiry", { expiresIn: -3600 }],
    ["signature", { signWithOtherKey: true }],
    ["algorithm (alg none)", { forge: "none" }],
    [
      "algorithm (HS256 keyed with the public key)",
      { forge: "hs256-public-key" },
    ],
    ["audiences (several, no azp)", { audiences: [CLIENT_ID, "other"] }],
    [
      "authorized party (several audiences, azp elsewhere)",
      { audiences: [CLIENT_ID, "other"], azp: "other" },
    ],
  ] as const)("rejects an ID token with the wrong %s", async (_name, plan) => {
    provider.state.plan = plan;
    const flow = await startLogin();
    const res = await callback(flow, flow.flowCookie);
    expect(res.statusCode).toBe(401);
    expect(sessionCount()).toBe(0);
  });

  it("rejects a replayed state", async () => {
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(302);
    const replay = await callback(flow, flow.flowCookie);
    expect(replay.statusCode).toBe(400);
    expect(sessionCount()).toBe(1);
  });

  it("rejects an unknown state", async () => {
    const flow = await startLogin();
    const res = await callback(
      { code: flow.code, state: "unknown" },
      "__Host-crm_login=unknown",
    );
    expect(res.statusCode).toBe(400);
  });

  it("rejects a callback from a browser that did not start the login", async () => {
    const flow = await startLogin();
    expect((await callback(flow)).statusCode).toBe(400);
    expect(sessionCount()).toBe(0);
  });

  it("rejects an expired login attempt", async () => {
    const flow = await startLogin();
    clock += 11 * 60_000;
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(400);
  });

  it("rejects a provider error answer", async () => {
    const flow = await startLogin();
    const res = await app.inject({
      method: "GET",
      url: `/auth/callback?error=access_denied&state=${flow.state}`,
      headers: { cookie: flow.flowCookie },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("provider unavailable", () => {
  it("answers a clear 503 on login and sets no cookie", async () => {
    provider.state.down = true;
    const res = await app.inject({ method: "GET", url: "/auth/login" });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("identity_provider_unavailable");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("answers 503 and no session when the provider fails during the callback", async () => {
    const flow = await startLogin();
    provider.state.down = true;
    const res = await callback(flow, flow.flowCookie);
    expect(res.statusCode).toBe(503);
    expect(
      cookieOf(res.headers["set-cookie"], "__Host-crm_session"),
    ).toBeUndefined();
    expect(sessionCount()).toBe(0);
  });

  it("answers 503 when the provider host is outside the egress allowlist", async () => {
    await app.close();
    db.close();
    await boot({ EGRESS_ALLOWED_HOSTS: "mail.cosmohpi.com" });
    const res = await app.inject({ method: "GET", url: "/auth/login" });
    expect(res.statusCode).toBe(503);
    expect(provider.state.tokenRequests).toBe(0);
  });

  it("answers 503 when login is not configured", async () => {
    await app.close();
    db.close();
    await boot({ OIDC_REDIRECT_URI: "" });
    expect(
      (await app.inject({ method: "GET", url: "/auth/login" })).statusCode,
    ).toBe(503);
  });
});

describe("session lifetime", () => {
  it("requires a session for /auth/session", async () => {
    const res = await app.inject({ method: "GET", url: "/auth/session" });
    expect(res.statusCode).toBe(401);
  });

  it("ends the session after the idle timeout", async () => {
    const cookie = await login();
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
    const cookie = await login();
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
    const cookie = await login();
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
    const cookie = await login();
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

describe("admin identity without an email claim", () => {
  it("accepts the exact admin sub alone when the provider sends no email", async () => {
    provider.state.plan = { omitEmail: true };
    const flow = await startLogin();
    const res = await callback(flow, flow.flowCookie);
    expect(res.statusCode).toBe(302);
    const cookie = pair(
      cookieOf(res.headers["set-cookie"], "__Host-crm_session")!,
    );
    const me = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(me.json()).toEqual({ email: "admin@cosmohpi.com" });
  });

  it("still refuses a sub that is not the admin when no email is sent", async () => {
    provider.state.plan = { omitEmail: true, sub: "another-sub" };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    expect(sessionCount()).toBe(0);
  });
});

describe("admin email comparison", () => {
  it("accepts the admin email whatever its letter case", async () => {
    provider.state.plan = { email: "ADMIN@Cosmohpi.COM" };
    expect(await login()).toBeTruthy();
  });
});

describe("refused identities are logged for the operator", () => {
  it("logs the sub and the reason of a refused login, never the code or the token", async () => {
    provider.state.plan = { sub: "unknown-sub-42" };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    const all = logs.join("\n");
    expect(all).toContain("unknown-sub-42");
    expect(all).toContain("sub-mismatch");
    expect(all).not.toContain(flow.code);
    expect(all).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
  });

  it("logs the sub when the email is not the admin's, without logging the email", async () => {
    provider.state.plan = { email: "someone@else.com" };
    const flow = await startLogin();
    expect((await callback(flow, flow.flowCookie)).statusCode).toBe(403);
    const all = logs.join("\n");
    expect(all).toContain("email-mismatch");
    expect(all).not.toContain("someone@else.com");
  });
});

describe("public client and scope", () => {
  it("sends no Authorization header on the token request when no secret is configured", async () => {
    await login();
    expect(provider.state.lastTokenAuthorization).toBeUndefined();
  });

  it("requests openid by default", async () => {
    const { location } = await startLogin();
    expect(new URL(location).searchParams.get("scope")).toBe("openid");
  });

  it("requests the scope set in OIDC_SCOPE", async () => {
    await app.close();
    db.close();
    await boot({ OIDC_SCOPE: "openid profile" });
    const { location } = await startLogin();
    expect(new URL(location).searchParams.get("scope")).toBe("openid profile");
  });
});
