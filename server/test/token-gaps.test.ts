import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// SAFE-5: a token never acts on the mail queue or the passwords of other
// accounts, and its audience (RFC 8707 resource) is checked on every route.

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp();
  current = { app, db };
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
  ).run("acc-root", "root@example.test", "super-admin");
  await app.ready();
  const mint = (scopes: string[], resource: string | null) => {
    const user = db
      .prepare("select id from users where email = ?")
      .get("root@example.test") as { id: number };
    const clientId = app.oauth.registerClient({
      clientName: "gaps",
      redirectUris: ["https://client.example/cb"],
    })!.clientId;
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId: user.id,
      clientId,
      scopes: scopes as never,
      resource,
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
  return { app, mint };
}

const ADMIN = ["admin:read", "admin:write"];

describe("admin-scoped OAuth token", () => {
  it.each([
    ["GET", "/api/admin/queue"],
    ["GET", "/api/admin/queue/q1"],
    ["POST", "/api/admin/queue/q1/retry"],
    ["DELETE", "/api/admin/queue/q1"],
  ])(
    "cannot reach the other accounts' mail queue: %s %s",
    async (method, url) => {
      const { app, mint } = await setup();
      const res = await app.inject({
        method: method as "GET",
        url,
        headers: mint(ADMIN, null),
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toMatch(/browser session/);
    },
  );

  it("cannot reset an account password", async () => {
    const { app, mint } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/acc-a/password",
      headers: { ...mint(ADMIN, null), "content-type": "application/json" },
      payload: { password: "Reset-Pass-7w1m!Xy8" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/browser session/);
  });
});

describe("audience is checked per route", () => {
  it("refuses an /mcp-bound token on a direct /api route", async () => {
    const { app, mint } = await setup();
    const origin = "http://localhost";
    const res = await app.inject({
      method: "GET",
      url: "/api/mail/accounts",
      headers: mint(["mail:read"], `${origin}/mcp`),
    });
    expect(res.statusCode).toBe(401);
  });

  it("refuses an /api-bound token on /mcp", async () => {
    const { app, mint } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        ...mint(["mail:read"], "http://localhost/api"),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("still accepts an /api-bound token on /api and an /mcp-bound token on /mcp", async () => {
    const { app, mint } = await setup();
    const api = await app.inject({
      method: "GET",
      url: "/api/mail/accounts",
      headers: mint(["mail:read"], "http://localhost/api"),
    });
    expect(api.statusCode).not.toBe(401);
    const mcp = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        ...mint(["mail:read"], "http://localhost/mcp"),
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(mcp.statusCode).toBe(200);
  });

  it("a forged bridge header does not let an /mcp-bound token onto /api", async () => {
    const { app, mint } = await setup();
    const res = await app.inject({
      method: "GET",
      url: "/api/mail/accounts",
      headers: {
        ...mint(["mail:read"], "http://localhost/mcp"),
        "x-mcp-bridge": "x",
      },
    });
    expect(res.statusCode).toBe(401);
  });
});
