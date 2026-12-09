import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

const REDIRECT = "https://client.example/cb";

async function setup() {
  const { app, db } = await makeBareApp(undefined, {
    requestsPerMinute: 10_000,
    authFailuresPerMinute: 10_000,
  });
  current = { app, db };
  const user = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
        )
        .run(`acc-${n}`, email, role).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const a = user("a", "user");
  const b = user("b", "user");
  const root = user("root", "super-admin");
  const clientId = app.oauth.registerClient({
    clientName: "Assistant",
    redirectUris: [REDIRECT],
  })!.clientId;
  const authorize = (userId: number) => {
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId,
      clientId,
      scopes: ["contacts:read"],
      resource: null,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      redirectUri: REDIRECT,
      actor: "test",
    });
    return { code, verifier };
  };
  const connect = (userId: number) => {
    const { code, verifier } = authorize(userId);
    const set = app.oauth.exchangeCode({
      code,
      clientId,
      redirectUri: REDIRECT,
      codeVerifier: verifier,
    });
    if (typeof set === "string") throw new Error(set);
    return set;
  };
  const key = (userId: number | null) =>
    app.tokens.create("k", "read", null, userId).token;
  await app.ready();
  const kill = (id: number, headers: Record<string, string>) =>
    app.inject({
      method: "POST",
      url: `/api/users/${id}/revoke-access`,
      headers,
    });
  const killAudits = () =>
    db.prepare("select * from audit_log where cause = 'kill_switch'").all();
  return {
    app,
    db,
    a,
    b,
    root,
    connect,
    authorize,
    key,
    kill,
    killAudits,
    clientId,
  };
}

describe("kill switch", () => {
  it("revokes every token kind of the user, writes one audit row, and leaves others alone", async () => {
    const e = await setup();
    const tokensA = [e.connect(e.a.id), e.connect(e.a.id)];
    const tokenB = e.connect(e.b.id);
    const pending = e.authorize(e.a.id);
    const keyA = e.key(e.a.id);
    const keyB = e.key(e.b.id);
    expect(e.app.oauth.verifyAccess(tokensA[0]!.accessToken)).toBeDefined();

    const res = await e.kill(e.a.id, e.a.headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ grants: 3, keys: 1 });

    for (const t of tokensA) {
      expect(e.app.oauth.verifyAccess(t.accessToken)).toBeUndefined();
      expect(
        e.app.oauth.refresh({
          token: t.refreshToken,
          clientId: e.clientId,
          origin: "https://api.example",
        }),
      ).toBe("invalid_grant");
    }
    expect(
      e.app.oauth.exchangeCode({
        code: pending.code,
        clientId: e.clientId,
        redirectUri: REDIRECT,
        codeVerifier: pending.verifier,
      }),
    ).toBe("invalid_grant");
    expect(e.app.tokens.verify(keyA)).toBeUndefined();
    expect(e.app.oauth.verifyAccess(tokenB.accessToken)).toBeDefined();
    expect(e.app.tokens.verify(keyB)).toBeDefined();
    expect(e.killAudits()).toHaveLength(1);
    expect(e.killAudits()[0]).toMatchObject({
      entity: "users",
      record_id: e.a.id,
      action: "update",
    });
  });

  it("answers 401 over HTTP to a revoked OAuth token and a revoked key", async () => {
    const e = await setup();
    const t = e.connect(e.a.id);
    const key = e.key(e.a.id);
    const get = (bearer: string) =>
      e.app.inject({
        method: "GET",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${bearer}` },
      });
    expect((await get(key)).statusCode).not.toBe(401);
    expect((await get(t.accessToken)).statusCode).not.toBe(401);
    await e.kill(e.a.id, e.a.headers);
    expect((await get(key)).statusCode).toBe(401);
    expect((await get(t.accessToken)).statusCode).toBe(401);
  });

  it("accepts a fresh grant after the switch", async () => {
    const e = await setup();
    e.connect(e.a.id);
    await e.kill(e.a.id, e.a.headers);
    const fresh = e.connect(e.a.id);
    expect(e.app.oauth.verifyAccess(fresh.accessToken)).toBeDefined();
  });

  it("accepts `me` for the caller's own user", async () => {
    const e = await setup();
    const t = e.connect(e.a.id);
    const res = await e.app.inject({
      method: "POST",
      url: "/api/users/me/revoke-access",
      headers: e.a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(e.app.oauth.verifyAccess(t.accessToken)).toBeUndefined();
  });

  it("lets the super-admin trigger it for any user", async () => {
    const e = await setup();
    const t = e.connect(e.b.id);
    const res = await e.kill(e.b.id, e.root.headers);
    expect(res.statusCode).toBe(200);
    expect(e.app.oauth.verifyAccess(t.accessToken)).toBeUndefined();
    expect(e.killAudits()).toHaveLength(1);
  });

  it("refuses another user, an unknown id, no session and an OAuth token, changing nothing", async () => {
    const e = await setup();
    const t = e.connect(e.a.id);
    const key = e.key(e.a.id);
    expect((await e.kill(e.a.id, e.b.headers)).statusCode).toBe(404);
    expect((await e.kill(9999, e.root.headers)).statusCode).toBe(404);
    expect((await e.kill(e.a.id, {})).statusCode).toBe(401);
    const viaOauth = await e.kill(e.a.id, {
      authorization: `Bearer ${t.accessToken}`,
    });
    expect([401, 403]).toContain(viaOauth.statusCode);
    expect(e.app.oauth.verifyAccess(t.accessToken)).toBeDefined();
    expect(e.app.tokens.verify(key)).toBeDefined();
    expect(e.killAudits()).toHaveLength(0);
  });

  it("revokes keys made through POST /auth/tokens and legacy ownerless keys (super-admin only)", async () => {
    const e = await setup();
    const created = await e.app.inject({
      method: "POST",
      url: "/auth/tokens",
      headers: e.root.headers,
      payload: { name: "mine", scope: "read" },
    });
    expect(created.statusCode).toBe(201);
    const viaRoute = created.json().token as string;
    expect(
      e.db.prepare("select user_id from api_tokens where name = 'mine'").get(),
    ).toEqual({ user_id: e.root.id });
    const legacy = e.key(null);
    const owned = e.key(e.root.id);
    const get = (bearer: string) =>
      e.app.inject({
        method: "GET",
        url: "/api/contacts",
        headers: { authorization: `Bearer ${bearer}` },
      });
    expect((await get(viaRoute)).statusCode).not.toBe(401);

    // A plain user's switch never touches another user's or an ownerless key.
    await e.kill(e.a.id, e.a.headers);
    expect((await get(viaRoute)).statusCode).not.toBe(401);
    expect((await get(legacy)).statusCode).not.toBe(401);

    await e.kill(e.root.id, e.root.headers);
    expect((await get(viaRoute)).statusCode).toBe(401);
    expect((await get(owned)).statusCode).toBe(401);
    expect((await get(legacy)).statusCode).toBe(401);
  });
});
