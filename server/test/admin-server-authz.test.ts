import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";

// Authorization matrix of SV-Server (O15 extension, next to its routes): every
// route is for the super-admin only.

const SAME_ORIGIN = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

const ROUTES = [
  ["GET", "/api/admin/domains/b/dns"],
  ["GET", "/api/admin/domains/b/dns/check"],
  ["GET", "/api/admin/accounts/d/aliases"],
  ["POST", "/api/admin/accounts/d/aliases", { name: "x1", domainId: "b" }],
  ["PATCH", "/api/admin/accounts/d/aliases/0", { enabled: false }],
  ["DELETE", "/api/admin/accounts/d/aliases/0"],
  ["GET", "/api/admin/groups"],
  ["GET", "/api/admin/groups/d"],
  ["POST", "/api/admin/groups", { name: "g1", domainId: "b" }],
  ["PATCH", "/api/admin/groups/n100", { description: "x" }],
  ["POST", "/api/admin/groups/n100/members", { accountId: "d" }],
  ["DELETE", "/api/admin/groups/n100/members/d"],
  ["DELETE", "/api/admin/groups/n100"],
  ["GET", "/api/admin/lists"],
  ["GET", "/api/admin/lists/n100"],
  ["POST", "/api/admin/lists", { name: "l1", domainId: "b" }],
  ["PATCH", "/api/admin/lists/n100", { description: "x" }],
  ["POST", "/api/admin/lists/n100/recipients", { address: "a@b.example" }],
  ["DELETE", "/api/admin/lists/n100/recipients/a%40b.example"],
  ["DELETE", "/api/admin/lists/n100"],
  ["GET", "/api/admin/queue"],
  ["GET", "/api/admin/queue/q1"],
  ["POST", "/api/admin/queue/q1/retry"],
  ["DELETE", "/api/admin/queue/q1"],
  ["GET", "/api/admin/todo"],
] as const;

const WRITES = ROUTES.filter(([method]) => method !== "GET");

describe("authorization matrix: server administration (SV-Server)", () => {
  it("refuses every request without a session (401)", async () => {
    const { app, fake } = await makeAdminApp();
    for (const [method, url, payload] of ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: SAME_ORIGIN,
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
    expect(fake.requests).toEqual([]);
  });

  it("refuses a user on every route (403), reaches Stalwart for none and audits nothing", async () => {
    const { app, a, b, fake, db } = await makeAdminApp();
    for (const who of [a, b]) {
      for (const [method, url, payload] of ROUTES) {
        const res = await app.inject({
          method,
          url,
          headers: who.headers,
          payload,
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    }
    expect(fake.requests).toEqual([]);
    expect(db.prepare("select count(*) as n from audit_log").get()).toEqual({
      n: 0,
    });
  });

  it("refuses a Sluice token on every route (401): administration is for a session", async () => {
    const { app, fake } = await makeAdminApp();
    const { token } = app.tokens.create("admin-try", "write");
    for (const [method, url, payload] of ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: { authorization: `Bearer ${token}`, ...SAME_ORIGIN },
        payload,
      });
      expect([401, 403], `${method} ${url}`).toContain(res.statusCode);
    }
    expect(fake.requests).toEqual([]);
  });

  it("lets the super-admin reach every route (never 401 or 403)", async () => {
    const { app, root } = await makeAdminApp();
    for (const [method, url, payload] of ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload,
      });
      expect([401, 403], `${method} ${url}`).not.toContain(res.statusCode);
    }
  });

  it("refuses an unknown field on every write that takes a body (400) and calls Stalwart for none", async () => {
    const { app, root, fake } = await makeAdminApp();
    const withBody = WRITES.filter(([, , payload]) => payload !== undefined);
    for (const [method, url, payload] of withBody) {
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload: { ...payload, unexpected: true },
      });
      expect(res.statusCode, `${method} ${url}`).toBe(400);
    }
    expect(fake.requests).toEqual([]);
  });
});
