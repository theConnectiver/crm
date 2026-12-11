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

// Shared policy: every per-account route is `own-account`, so the guard (not
// the handler) keeps a user on their own account. Add a prefix here when a
// module joins.
const OWN_ACCOUNT_PREFIXES = ["/api/calendar/", "/api/mail/"];
// Routes under those prefixes that legitimately use another policy.
const OWN_ACCOUNT_EXCEPTIONS = new Map([
  // No :accountId in the URL: the answer is limited to the accounts the user may open.
  ["GET /api/calendar/accounts", "session-or-oauth"],
  ["GET /api/mail/accounts", "session-or-oauth"],
  ["GET /api/mail/inboxes/messages", "session-or-oauth"],
  // No :accountId in the URL: the answer is limited to the caller's own rows (HUB-7).
  ["GET /api/mail/conversations", "session-or-oauth"],
  ["GET /api/mail/conversations/:key/messages", "session-or-oauth"],
  // Snooze and pin (CAL-4): the caller's own preference rows.
  ["PUT /api/mail/conversations/:key/snooze", "session-or-oauth"],
  ["DELETE /api/mail/conversations/:key/snooze", "session-or-oauth"],
  ["PUT /api/mail/conversations/:key/pin", "session-or-oauth"],
  ["DELETE /api/mail/conversations/:key/pin", "session-or-oauth"],
]);

describe("shared policy: own-account", () => {
  async function violations(app: FastifyInstance) {
    await app.ready();
    return app.routeTable
      .filter(
        ({ method, url }) =>
          method !== "HEAD" &&
          method !== "OPTIONS" &&
          OWN_ACCOUNT_PREFIXES.some((p) => url.startsWith(p)),
      )
      .filter(({ method, url, config }) => {
        const expected =
          OWN_ACCOUNT_EXCEPTIONS.get(`${method} ${url}`) ?? "own-account";
        return config?.policy !== expected;
      })
      .map(({ method, url, config }) => `${method} ${url}: ${config?.policy}`);
  }

  it("has no /api/calendar/* route on session instead of own-account, except the account list", async () => {
    const { makeCalendarApp } = await import("./calendar-helpers.ts");
    const cal = await makeCalendarApp();
    try {
      const covered = cal.app.routeTable.filter(({ url }) =>
        url.startsWith("/api/calendar/"),
      );
      expect(covered.length).toBeGreaterThan(5);
      expect(await violations(cal.app)).toEqual([]);
    } finally {
      await cal.close();
    }
  });

  it("has no /api/mail/* route on session instead of own-account, except the account list, upload and composer routes included (ML5)", async () => {
    const app = await fresh();
    await app.ready();
    const mail = app.routeTable
      .filter(({ url }) => url.startsWith("/api/mail/"))
      .map(({ method, url }) => `${method} ${url}`);
    for (const route of [
      "GET /api/mail/accounts/:accountId/identities",
      "GET /api/mail/accounts/:accountId/recipients",
      "GET /api/mail/accounts/:accountId/messages/:emailId/reply",
      "GET /api/mail/accounts/:accountId/drafts/:emailId",
      "POST /api/mail/accounts/:accountId/drafts",
      "POST /api/mail/accounts/:accountId/send",
      "POST /api/mail/accounts/:accountId/blobs",
    ]) {
      expect(mail, route).toContain(route);
    }
    expect(await violations(app)).toEqual([]);
  });

  it("fails when a calendar route is declared with the session policy (fixture)", async () => {
    const app = await fresh();
    app.get(
      "/api/calendar/accounts/:accountId/oops",
      { config: { policy: "session" } },
      async () => ({}),
    );
    app.get(
      "/api/calendar/accounts/:accountId/fine",
      { config: { policy: "own-account" } },
      async () => ({}),
    );
    expect(await violations(app)).toEqual([
      "GET /api/calendar/accounts/:accountId/oops: session",
    ]);
  });
});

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
      "GET /.well-known/oauth-authorization-server",
      "GET /.well-known/oauth-protected-resource",
      "GET /.well-known/oauth-protected-resource/api",
      "GET /.well-known/oauth-protected-resource/mcp",
      "GET /healthz",
      "GET /oauth/authorize",
      "GET /oauth/consent",
      "GET /openapi.json",
      "OPTIONS /.well-known/oauth-authorization-server",
      "OPTIONS /.well-known/oauth-protected-resource",
      "OPTIONS /.well-known/oauth-protected-resource/api",
      "OPTIONS /.well-known/oauth-protected-resource/mcp",
      "OPTIONS /oauth/register",
      "OPTIONS /oauth/revoke",
      "OPTIONS /oauth/token",
      "POST /api/auth/login",
      "POST /oauth/consent",
      "POST /oauth/register",
      "POST /oauth/revoke",
      "POST /oauth/token",
    ]);
  });

  it("names the policies: session, Sluice token, own account, super-admin and operator", () => {
    expect(Object.keys(POLICIES).sort()).toEqual([
      "booking-token",
      "calendar-indexer",
      "ics-feed-token",
      "intake-scanner",
      "mail-indexer",
      "operator",
      "own-account",
      "push-poller",
      "session",
      "session-or-oauth",
      "session-or-token",
      "super-admin",
      "super-admin-session",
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
