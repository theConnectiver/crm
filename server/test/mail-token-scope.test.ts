import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

// SAFE-1: a token (OAuth or API key) reads only its own user's mailbox, even
// when its user is the super-admin and the grant carries an admin scope. The
// super-admin's browser session keeps reading every mailbox (PRD D2, O15).

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  const accounts = {
    ...defaultMailAccounts(),
    "acc-root": { address: "root@example.test", mailboxes: [], emails: [] },
  };
  const server = await startFakeMailServer({ accounts, directory: [] });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
  ).run("acc-root", "root@example.test", "super-admin");
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
  ).run("acc-a", "a@example.test", "user");
  await app.ready();
  const mint = (email: string, scopes: string[]) => {
    const user = db
      .prepare("select id from users where email = ?")
      .get(email) as {
      id: number;
    };
    const clientId = app.oauth.registerClient({
      clientName: "scope",
      redirectUris: ["https://client.example/cb"],
    })!.clientId;
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId: user.id,
      clientId,
      scopes: scopes as never,
      resource: null,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      redirectUri: "https://client.example/cb",
      actor: "test",
    });
    const set = app.oauth.exchangeCode({
      code,
      clientId,
      redirectUri: "https://client.example/cb",
      codeVerifier: verifier,
    });
    if (typeof set === "string") throw new Error(set);
    return { authorization: `Bearer ${set.accessToken}` };
  };
  const rootToken = mint("root@example.test", ["mail:read", "admin:read"]);
  const rootSession = {
    cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-root", email: "root@example.test" })}`,
    "sec-fetch-site": "same-origin",
  };
  const get = (headers: Record<string, string>, url: string) =>
    app.inject({ method: "GET", url, headers });
  return { app, server, rootToken, rootSession, get };
}

describe("super-admin OAuth token with mail:read and an admin scope", () => {
  it("lists only its own mailbox", async () => {
    const { rootToken, get, server } = await setup();

    const res = await get(rootToken, "/api/mail/accounts");

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { accountId: "acc-root", email: "root@example.test" },
    ]);
    expect(server.requests.length).toBe(0);
  });

  it("answers 403 on another account's mail routes without reaching Stalwart", async () => {
    const { rootToken, get, server } = await setup();

    for (const path of ["mailboxes", "messages", "identities"]) {
      const res = await get(rootToken, `/api/mail/accounts/acc-a/${path}`);
      expect(res.statusCode, path).toBe(403);
    }
    expect(server.requests).toEqual([]);
  });

  it("answers 403 on every per-account route of the registry for another account, any method", async () => {
    const { app, rootToken, server } = await setup();
    const routes = app.routeTable.filter(
      ({ method, config }) =>
        method !== "HEAD" &&
        method !== "OPTIONS" &&
        config?.policy === "own-account",
    );
    expect(routes.length).toBeGreaterThan(15);

    for (const { method, url } of routes) {
      const concrete = url.replace(/:accountId/, "acc-a").replace(/:\w+/g, "1");
      const res = await app.inject({
        method,
        url: concrete,
        headers: rootToken,
        payload: method === "GET" || method === "DELETE" ? undefined : {},
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(server.requests).toEqual([]);
  });

  it("still opens its own mailbox", async () => {
    const { rootToken, get } = await setup();

    const res = await get(rootToken, "/api/mail/accounts/acc-root/mailboxes");

    expect(res.statusCode).toBe(200);
  });
});

describe("super-admin browser session", () => {
  it("keeps reading every mailbox", async () => {
    const { rootSession, get } = await setup();

    const res = await get(rootSession, "/api/mail/accounts/acc-a/mailboxes");

    expect(res.statusCode).toBe(200);
  });
});

describe("API key (crm_)", () => {
  it("cannot read any mailbox", async () => {
    const { app, get } = await setup();
    const key = app.tokens.create("k", "write").token;

    const res = await get(
      { authorization: `Bearer ${key}` },
      "/api/mail/accounts/acc-a/mailboxes",
    );

    expect(res.statusCode).toBe(401);
  });
});
