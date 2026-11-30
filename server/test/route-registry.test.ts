import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { ALLOWLIST } from "../src/auth/allowlist.ts";
import { POLICIES, findPolicyViolations } from "../src/auth/policy.ts";
import { makeBareApp } from "./helpers.ts";

const open: { app: FastifyInstance; close: () => void }[] = [];
afterEach(async () => {
  while (open.length) {
    const { app, close } = open.pop()!;
    await app.close();
    close();
  }
});
async function fresh() {
  const { app, db } = await makeBareApp();
  open.push({ app, close: () => db.close() });
  return app;
}

describe("route registry (deny by default)", () => {
  it("every registered route is on the allowlist or declares a policy", async () => {
    const app = await fresh();
    await app.ready();
    expect(app.routeTable.length).toBeGreaterThan(20);
    expect(findPolicyViolations(app.routeTable)).toEqual([]);
  });

  it("fails when a route is added without a policy (fixture)", async () => {
    const app = await fresh();
    app.get("/api/forgotten", async () => ({ ok: true }));
    app.post("/api/also-forgotten", async () => ({ ok: true }));
    app.get(
      "/api/covered",
      { config: { policy: "session-or-token" } },
      async () => ({ ok: true }),
    );
    await app.ready();
    expect(findPolicyViolations(app.routeTable)).toEqual([
      "GET /api/forgotten: no policy and not on the allowlist",
      "POST /api/also-forgotten: no policy and not on the allowlist",
    ]);
  });

  it("fails on a route that uses the operator policy or an unknown one", async () => {
    const app = await fresh();
    app.get("/api/op", { config: { policy: "operator" } }, async () => ({}));
    app.get(
      "/api/typo",
      // @ts-expect-error not a policy name
      { config: { policy: "sesion" } },
      async () => ({}),
    );
    await app.ready();
    expect(findPolicyViolations(app.routeTable)).toEqual([
      'GET /api/op: policy "operator" cannot be used by a route',
      'GET /api/typo: unknown policy "sesion"',
    ]);
  });

  it("pins the allowlist to the strict minimum", () => {
    expect([...ALLOWLIST].sort()).toEqual([
      "GET /auth/callback",
      "GET /auth/login",
      "GET /healthz",
      "POST /api/auth/login",
    ]);
  });

  it("names the policies: session, Sluice token, super-admin and operator", () => {
    expect(Object.keys(POLICIES).sort()).toEqual([
      "operator",
      "session",
      "session-or-token",
      "super-admin",
    ]);
  });

  it("refuses an authenticated request to a route with no policy", async () => {
    const app = await fresh();
    app.get("/api/forgotten", async () => ({ ok: true }));
    await app.ready();
    const { token } = app.tokens.create("t", "write");
    const anonymous = await app.inject({
      method: "GET",
      url: "/api/forgotten",
    });
    const withToken = await app.inject({
      method: "GET",
      url: "/api/forgotten",
      headers: { authorization: `Bearer ${token}` },
    });
    expect([anonymous.statusCode, withToken.statusCode]).toEqual([401, 403]);
  });
});
