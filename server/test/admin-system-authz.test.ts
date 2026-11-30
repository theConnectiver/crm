import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";

// Authorization matrix of SV-System (O15 extension, next to its routes): every
// antispam and system route is for the super-admin only.

const SAME_ORIGIN = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

// In this order: the entries created by the POSTs take the next fixture ids
// (n100 sender, n101 blocked IP, n102 allowed IP).
const SYSTEM_ROUTES = [
  ["GET", "/api/admin/spam/settings"],
  ["PATCH", "/api/admin/spam/settings", { scoreSpam: 6 }],
  ["GET", "/api/admin/spam/learning"],
  ["PATCH", "/api/admin/spam/learning", { minHamSamples: 20 }],
  ["GET", "/api/admin/spam/accounts/d/senders/allow"],
  [
    "POST",
    "/api/admin/spam/accounts/d/senders/allow",
    { address: "a@b.example" },
  ],
  ["DELETE", "/api/admin/spam/accounts/d/senders/allow/n100"],
  ["GET", "/api/admin/spam/accounts/d/senders/block"],
  ["GET", "/api/admin/spam/ips/block"],
  ["POST", "/api/admin/spam/ips/block", { address: "198.51.100.7" }],
  ["POST", "/api/admin/spam/ips/allow", { address: "203.0.113.7" }],
  ["DELETE", "/api/admin/spam/ips/block/n101"],
  ["GET", "/api/admin/reports/dmarc/received"],
  ["GET", "/api/admin/reports/dmarc/received/dx1"],
  ["GET", "/api/admin/reports/tls/outgoing"],
  ["GET", "/api/admin/logs"],
  ["GET", "/api/admin/certificates"],
] as const;

const WRITES = SYSTEM_ROUTES.filter(([method]) => method !== "GET");

describe("authorization matrix: antispam and system (SV-System)", () => {
  it("refuses every request without a session (401)", async () => {
    const { app, fake } = await makeAdminApp();
    for (const [method, url, payload] of SYSTEM_ROUTES) {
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
      for (const [method, url, payload] of SYSTEM_ROUTES) {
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

  it("lets the super-admin through on every route (2xx) and audits each write", async () => {
    const { app, root, db } = await makeAdminApp();
    for (const [method, url, payload] of SYSTEM_ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBeLessThan(300);
    }
    const audited = db
      .prepare(
        "select count(*) as n from audit_log where entity like 'stalwart_spam_%' and actor = ?",
      )
      .get(`session:${root.email}`) as { n: number };
    expect(audited.n).toBe(WRITES.length);
  });

  it("registers every SV-System route under the super-admin policy, each one in the matrix", async () => {
    const { app } = await makeAdminApp();
    await app.ready();
    const mine = app.routeTable.filter(
      ({ method, url }) =>
        method !== "HEAD" &&
        method !== "OPTIONS" &&
        /^\/api\/admin\/(spam|reports|logs|certificates)\b/.test(url),
    );
    expect(mine.length).toBeGreaterThan(10);
    expect(
      mine.filter(({ config }) => config?.policy !== "super-admin"),
    ).toEqual([]);
    // A registered route the matrix does not exercise would escape the 403 check.
    const unexercised = mine.filter(({ method, url }) => {
      const pattern = new RegExp(`^${url.replace(/:\w+/g, "[^/]+")}$`);
      return !SYSTEM_ROUTES.some(([m, u]) => m === method && pattern.test(u));
    });
    expect(unexercised.map(({ method, url }) => `${method} ${url}`)).toEqual(
      [],
    );
  });

  it("never returns or logs the administration key", async () => {
    const { app, root, fake } = await makeAdminApp();
    for (const [method, url, payload] of SYSTEM_ROUTES) {
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload,
      });
      expect(res.body, `${method} ${url}`).not.toContain(fake.key);
    }
  });
});
