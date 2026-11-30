import { describe, expect, it } from "vitest";
import { redactDetails, LOG_GET_CHUNK } from "../src/admin/logs.ts";
import { makeAdminApp } from "./admin-helpers.ts";

// Input hardening of the SV-System routes: unknown keys, malformed or
// out-of-enum parameters, and the log redaction and chunking. Each refusal must
// happen before any call to Stalwart.

type Call = [string, Record<string, unknown>, string];
const methodCalls = (
  fake: Awaited<ReturnType<typeof makeAdminApp>>["fake"],
): Call[] =>
  fake.requests.flatMap(
    (r) => (r.body as { methodCalls?: Call[] } | null)?.methodCalls ?? [],
  );

describe("administration: unknown keys are refused before Stalwart (400)", () => {
  const CASES = [
    ["PATCH", "/api/admin/spam/settings", { scoreSpam: 6, extra: 1 }],
    ["PATCH", "/api/admin/spam/learning", { minHamSamples: 20, extra: 1 }],
    [
      "POST",
      "/api/admin/spam/accounts/d/senders/allow",
      { address: "a@b.example", extra: 1 },
    ],
    ["POST", "/api/admin/spam/ips/block", { address: "198.51.100.7", x: 1 }],
    ["GET", "/api/admin/logs?unknown=1"],
    ["GET", "/api/admin/reports/dmarc/received?unknown=1"],
  ] as const;

  for (const [method, url, payload] of CASES) {
    it(`${method} ${url}`, async () => {
      const { app, root, fake } = await makeAdminApp();
      const before = fake.requests.length;
      const res = await app.inject({
        method,
        url,
        headers: root.headers,
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(fake.requests).toHaveLength(before);
    });
  }
});

describe("administration: malformed identifiers and enums never reach Stalwart", () => {
  const BAD = [
    // account id, item id, list: one case per route family
    ["GET", "/api/admin/spam/accounts/..%2Fx/senders/allow"],
    ["GET", "/api/admin/spam/accounts/a%20b/senders/allow"],
    ["GET", "/api/admin/spam/accounts/%2e/senders/block"],
    ["DELETE", "/api/admin/spam/accounts/d/senders/allow/..%2Fx"],
    ["DELETE", "/api/admin/spam/ips/allow/a%20b"],
    ["DELETE", "/api/admin/spam/ips/block/%2e"],
    ["GET", "/api/admin/reports/dmarc/received/..%2Fx"],
    ["GET", "/api/admin/reports/tls/outgoing/a%20b"],
    ["GET", "/api/admin/reports/tls/outgoing/%2e"],
    // out of enum
    ["GET", "/api/admin/spam/accounts/d/senders/maybe"],
    ["GET", "/api/admin/spam/ips/maybe"],
    ["GET", "/api/admin/reports/spf/received"],
    ["GET", "/api/admin/reports/dmarc/sideways"],
  ] as const;

  it("answers 400 or 404 and makes no Stalwart call", async () => {
    const { app, root, fake } = await makeAdminApp();
    const before = fake.requests.length;
    for (const [method, url] of BAD) {
      const res = await app.inject({ method, url, headers: root.headers });
      expect([400, 404], `${method} ${url}`).toContain(res.statusCode);
    }
    expect(fake.requests).toHaveLength(before);
  });
});

describe("administration: log redaction", () => {
  const SECRET = "S3cr3tValue-9f8e7d";
  const cases: [string, string][] = [
    ["Authorization: Basic dXNlcjpwYXNz", "Authorization: [redacted]"],
    [
      "authorization=Digest user=bob, response=abc123",
      "authorization=[redacted]",
    ],
    ["Authorization : Negotiate " + SECRET, "Authorization : [redacted]"],
    ["sent Bearer " + SECRET + " ok", "sent Bearer [redacted] ok"],
    ["token=" + SECRET + " next", "token=[redacted] next"],
    ["api_key: " + SECRET, "api_key: [redacted]"],
    ["X-Api-Key=" + SECRET, "X-Api-Key=[redacted]"],
    ["password=" + SECRET, "password=[redacted]"],
    ['{"password":"' + SECRET + ' with space"}', '{"password":[redacted]}'],
    ["client_secret = " + SECRET, "client_secret = [redacted]"],
    ["access_token: " + SECRET, "access_token: [redacted]"],
  ];
  for (const [input, expected] of cases) {
    it(`masks ${input.split(/[ =:"]/)[0]} -> ${expected.slice(0, 30)}`, () => {
      const out = redactDetails(input);
      expect(out).toBe(expected);
      expect(out).not.toContain(SECRET);
    });
  }

  it("keeps a text with no credential as it is", () => {
    expect(redactDetails("Connection from 203.0.113.5")).toBe(
      "Connection from 203.0.113.5",
    );
  });

  it("filters q on the redacted text: a masked secret cannot be searched", async () => {
    const { app, root, fake } = await makeAdminApp();
    fake.seed("x:Log", {
      id: "sec1",
      timestamp: "2026-11-30T09:00:00Z",
      level: "error",
      event: "auth.failed",
      details: `login failed password=${SECRET} for carol`,
    });
    const search = async (q: string) =>
      (
        await app.inject({
          url: `/api/admin/logs?q=${encodeURIComponent(q)}`,
          headers: root.headers,
        })
      ).json();
    expect((await search(SECRET)).lines).toEqual([]);
    const visible = await search("carol");
    expect(visible.lines).toHaveLength(1);
    expect(visible.lines[0].details).toBe(
      "login failed password=[redacted] for carol",
    );
  });
});

describe("administration: log scan is chunked", () => {
  it("reads 2000 entries with at least 4 calls of at most 500 ids, newest ids first", async () => {
    const { app, root, fake } = await makeAdminApp();
    for (let i = 0; i < 2100; i++) {
      fake.seed("x:Log", {
        id: `bulk${i}`,
        timestamp: "2026-11-29T00:00:00Z",
        level: "debug",
        event: "smtp.connection-start",
        details: "bulk",
      });
    }
    const res = await app.inject({
      url: "/api/admin/logs",
      headers: root.headers,
    });
    expect(res.json()).toMatchObject({ scanned: 2000, partial: true });
    const calls = methodCalls(fake);
    const gets = calls.filter(([m]) => m === "x:Log/get");
    expect(gets.length).toBeGreaterThanOrEqual(4);
    for (const [, args] of gets) {
      expect((args.ids as string[]).length).toBeLessThanOrEqual(LOG_GET_CHUNK);
    }
    const query = calls.find(([m]) => m === "x:Log/query")!;
    expect(query[1]).toMatchObject({
      limit: 2000,
      sort: [{ property: "id", isAscending: false }],
    });
    // Descending ids: the window holds the last-seeded entries.
    expect((gets[0]![1].ids as string[])[0]).toBe("bulk2099");
  });
});
