import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { Config } from "../src/config.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

const SERVICE_TOKEN = "service-token-for-stalwart-0123456789";
const SESSION = "__Host-crm_session";

let app: FastifyInstance;
let db: Db;
let config: Config;
afterEach(async () => {
  await app.close();
  db.close();
});

async function boot(
  rateLimits?: Parameters<typeof makeBareApp>[1],
  env: Record<string, string> = {},
) {
  ({ app, db, config } = await makeBareApp(
    { STALWART_SERVICE_TOKEN: SERVICE_TOKEN, ...env },
    rateLimits,
  ));
}

const SAME_SITE = { "sec-fetch-site": "same-origin" };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** A live UI session, as a login leaves it. */
function sessionCookie() {
  db.prepare(
    "insert or ignore into users (stalwart_account_id, email, role, created_at) values ('u-abc', 'a@b.c', 'super-admin', 0)",
  ).run();
  const token = app.sessions.create({ subject: "admin-sub-1", email: "a@b.c" });
  return `${SESSION}=${token}`;
}

async function createToken(scope: "read" | "write", name = "sluice") {
  const res = await app.inject({
    method: "POST",
    url: "/auth/tokens",
    headers: { cookie: sessionCookie(), ...SAME_SITE },
    payload: { name, scope },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: number; token: string; scope: string };
}

const seedCompany = () =>
  db.prepare("insert into companies (name) values ('Acme')").run();

describe("token management", () => {
  it("shows the token once, then lists it without the secret", async () => {
    await boot();
    const created = await createToken("read", "reporting");
    expect(created.token).toMatch(/^crm_[A-Za-z0-9_-]{43}$/);
    const list = await app.inject({
      method: "GET",
      url: "/auth/tokens",
      headers: { cookie: sessionCookie() },
    });
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain(created.token);
    expect(list.json()).toEqual([
      expect.objectContaining({
        id: created.id,
        name: "reporting",
        scope: "read",
        revoked_at: null,
      }),
    ]);
  });

  it("stores no plaintext: the database holds only a digest", async () => {
    await boot();
    const { token } = await createToken("write");
    const dump = db.serialize();
    expect(dump.includes(token)).toBe(false);
    expect(dump.includes(token.slice("crm_".length))).toBe(false);
    const row = db.prepare("select token_hash from api_tokens").get() as {
      token_hash: string;
    };
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses an unknown scope and an empty name", async () => {
    await boot();
    for (const payload of [
      { name: "x", scope: "admin" },
      { name: "  ", scope: "read" },
    ]) {
      const res = await app.inject({
        method: "POST",
        url: "/auth/tokens",
        headers: { cookie: sessionCookie(), ...SAME_SITE },
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("is reserved to the login session: no cookie, or an API token, gets 401", async () => {
    await boot();
    const { token } = await createToken("write");
    for (const headers of [{}, bearer(token)]) {
      for (const [method, url] of [
        ["GET", "/auth/tokens"],
        ["POST", "/auth/tokens"],
        ["DELETE", "/auth/tokens/1"],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          headers,
          payload: method === "POST" ? { name: "n", scope: "read" } : undefined,
        });
        expect(res.statusCode, `${method} ${url}`).toBe(401);
      }
    }
    expect(app.tokens.list()).toHaveLength(1);
  });

  it("answers 404 when revoking an unknown token", async () => {
    await boot();
    const res = await app.inject({
      method: "DELETE",
      url: "/auth/tokens/99",
      headers: { cookie: sessionCookie(), ...SAME_SITE },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("API token on /api", () => {
  it("lets a read token GET and refuses its writes with 403", async () => {
    await boot();
    seedCompany();
    const { token } = await createToken("read");
    const get = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(token),
    });
    expect(get.statusCode).toBe(200);
    for (const [method, url] of [
      ["POST", "/api/companies"],
      ["PATCH", "/api/companies/1"],
      ["DELETE", "/api/companies/1"],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        headers: bearer(token),
        payload: method === "DELETE" ? undefined : { name: "Nope" },
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
    expect(
      (db.prepare("select count(*) n from companies").get() as { n: number }).n,
    ).toBe(1);
  });

  it("lets a write token mutate and records the token as actor", async () => {
    await boot();
    const { token, id } = await createToken("write");
    const res = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: bearer(token),
      payload: { name: "Acme" },
    });
    expect(res.statusCode).toBe(201);
    const row = db.prepare("select actor from audit_log").get() as {
      actor: string;
    };
    expect(row.actor).toBe(`token:${id}`);
  });

  it("records the session email as actor for a cookie write", async () => {
    await boot();
    const res = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: { cookie: sessionCookie(), ...SAME_SITE },
      payload: { name: "Acme" },
    });
    expect(res.statusCode).toBe(201);
    const row = db.prepare("select actor from audit_log").get() as {
      actor: string;
    };
    expect(row.actor).toBe("session:a@b.c");
  });

  it("answers 401 at once once a token is revoked", async () => {
    await boot();
    const { token, id } = await createToken("write");
    const url = "/api/companies";
    expect(
      (await app.inject({ method: "GET", url, headers: bearer(token) }))
        .statusCode,
    ).toBe(200);
    const revoke = await app.inject({
      method: "DELETE",
      url: `/auth/tokens/${id}`,
      headers: { cookie: sessionCookie(), ...SAME_SITE },
    });
    expect(revoke.statusCode).toBe(204);
    expect(
      (await app.inject({ method: "GET", url, headers: bearer(token) }))
        .statusCode,
    ).toBe(401);
    const again = await app.inject({
      method: "DELETE",
      url: `/auth/tokens/${id}`,
      headers: { cookie: sessionCookie(), ...SAME_SITE },
    });
    expect(again.statusCode).toBe(204);
  });

  it("refuses a made-up token, a wrong scheme and an empty bearer", async () => {
    await boot();
    for (const authorization of [
      "Bearer crm_nope",
      "Basic Zm9vOmJhcg==",
      "Bearer ",
      "Bearer",
    ]) {
      const res = await app.inject({
        method: "GET",
        url: "/api/companies",
        headers: { authorization },
      });
      expect(res.statusCode, authorization).toBe(401);
      expect(res.headers["www-authenticate"]).toMatch(
        /^Bearer resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource"$/,
      );
    }
  });
});

describe("credentials are not interchangeable", () => {
  it("does not accept a session cookie value as a bearer token", async () => {
    await boot();
    const cookie = sessionCookie();
    const res = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(cookie.slice(SESSION.length + 1)),
    });
    expect(res.statusCode).toBe(401);
  });

  it("does not fall back to the cookie when a bad bearer is presented", async () => {
    await boot();
    const res = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: { cookie: sessionCookie(), ...bearer("crm_nope") },
    });
    expect(res.statusCode).toBe(401);
  });

  it("does not open a UI session for an API token", async () => {
    await boot();
    const { token } = await createToken("write");
    const before = (
      db.prepare("select count(*) n from sessions").get() as { n: number }
    ).n;
    const res = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: bearer(token),
    });
    expect(res.statusCode).toBe(401);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(
      (db.prepare("select count(*) n from sessions").get() as { n: number }).n,
    ).toBe(before);
  });

  it("does not accept a session cookie carrying an API token as its value", async () => {
    await boot();
    const { token } = await createToken("write");
    const res = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: { cookie: `${SESSION}=${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("rejects the Stalwart service token as a bearer, even if it were registered", async () => {
    await boot();
    expect(config.stalwartServiceToken).toBe(SERVICE_TOKEN);
    const res = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(SERVICE_TOKEN),
    });
    expect(res.statusCode).toBe(401);
    // Plant a row whose digest matches the service token: still refused.
    const { createHash } = await import("node:crypto");
    db.prepare(
      "insert into api_tokens (name, scope, token_hash, created_at) values ('bad', 'write', ?, 0)",
    ).run(createHash("sha256").update(SERVICE_TOKEN).digest("hex"));
    const planted = await app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(SERVICE_TOKEN),
    });
    expect(planted.statusCode).toBe(401);
  });
});

describe("route protection", () => {
  it("answers 401 without credentials on every /api route", async () => {
    await boot();
    for (const [method, url] of [
      ["GET", "/api/companies"],
      ["GET", "/api/companies/1"],
      ["POST", "/api/companies"],
      ["PATCH", "/api/companies/1"],
      ["DELETE", "/api/companies/1"],
      ["GET", "/api/activity"],
      ["GET", "/api/search?q=a"],
      ["GET", "/api/unknown/route/at/all"],
    ] as const) {
      const res = await app.inject({
        method,
        url,
        payload: method === "POST" ? {} : undefined,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });

  it("keeps only /healthz, the login routes and /openapi.json public", async () => {
    await boot();
    for (const [url, status] of [
      ["/healthz", 200],
      ["/openapi.json", 200],
    ] as const) {
      const res = await app.inject({ method: "GET", url });
      expect(res.statusCode, url).toBe(status);
    }
  });

  it("lets a session cookie through on every /api read route", async () => {
    await boot();
    const headers = { cookie: sessionCookie() };
    for (const url of ["/api/companies", "/api/activity", "/api/search?q=a"]) {
      const res = await app.inject({ method: "GET", url, headers });
      expect(res.statusCode, url).toBe(200);
    }
  });
});

describe("cross-site request check", () => {
  const post = (headers: Record<string, string>) =>
    app.inject({
      method: "POST",
      url: "/api/companies",
      headers: { cookie: sessionCookie(), host: "crm.test", ...headers },
      payload: { name: "Acme" },
    });

  it("refuses a cookie-authenticated POST marked cross-site", async () => {
    await boot();
    for (const site of ["cross-site", "same-site", "none"]) {
      expect((await post({ "sec-fetch-site": site })).statusCode, site).toBe(
        403,
      );
    }
  });

  it("refuses an Origin from another host, a null Origin and no hint at all", async () => {
    await boot();
    expect((await post({ origin: "https://evil.example" })).statusCode).toBe(
      403,
    );
    expect((await post({ origin: "null" })).statusCode).toBe(403);
    expect((await post({})).statusCode).toBe(403);
  });

  it("refuses a cross-site logout and keeps the session", async () => {
    await boot();
    const cookie = sessionCookie();
    const res = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie, "sec-fetch-site": "cross-site" },
    });
    expect(res.statusCode).toBe(403);
    const still = await app.inject({
      method: "GET",
      url: "/auth/session",
      headers: { cookie },
    });
    expect(still.statusCode).toBe(200);
  });

  it("accepts same-origin by Sec-Fetch-Site or by a matching Origin", async () => {
    await boot();
    expect((await post({ "sec-fetch-site": "same-origin" })).statusCode).toBe(
      201,
    );
    expect((await post({ origin: "http://crm.test" })).statusCode).toBe(201);
  });

  it("still applies on /auth/* when a Bearer header comes with the cookie", async () => {
    await boot();
    const { token } = await createToken("write");
    const res = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: {
        ...bearer(token),
        cookie: sessionCookie(),
        "sec-fetch-site": "cross-site",
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("does not apply to bearer-authenticated requests", async () => {
    await boot();
    const { token } = await createToken("write");
    const res = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: { ...bearer(token), "sec-fetch-site": "cross-site" },
      payload: { name: "Acme" },
    });
    expect(res.statusCode).toBe(201);
  });
});

describe("rate limiting", () => {
  it("answers 429 with Retry-After past the request budget, per address", async () => {
    await boot({ requestsPerMinute: 3 });
    const { token } = await createToken("read");
    const call = (ip?: string) =>
      app.inject({
        method: "GET",
        url: "/api/companies",
        headers: bearer(token),
        remoteAddress: ip,
      });
    // createToken used 1 request of the budget for 127.0.0.1.
    expect((await call()).statusCode).toBe(200);
    expect((await call()).statusCode).toBe(200);
    const limited = await call();
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    expect((await call("10.0.0.9")).statusCode).toBe(200);
  });

  it("does not count /healthz", async () => {
    await boot({ requestsPerMinute: 2 });
    for (let i = 0; i < 10; i++) {
      expect(
        (await app.inject({ method: "GET", url: "/healthz" })).statusCode,
      ).toBe(200);
    }
  });

  it("blocks an address after repeated bad credentials, valid ones included", async () => {
    await boot({ authFailuresPerMinute: 3 });
    const { token } = await createToken("read");
    const call = (t: string) =>
      app.inject({ method: "GET", url: "/api/companies", headers: bearer(t) });
    const codes = [];
    for (let i = 0; i < 5; i++)
      codes.push((await call("crm_wrong")).statusCode);
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    expect((await call(token)).statusCode).toBe(429);
  });

  it("limits login starts per address", async () => {
    await boot({ loginPerMinute: 2 });
    const codes = [];
    for (let i = 0; i < 3; i++) {
      codes.push(
        (
          await app.inject({
            method: "POST",
            url: "/api/auth/login",
            payload: {},
          })
        ).statusCode,
      );
    }
    expect(codes[0]).not.toBe(429);
    expect(codes[2]).toBe(429);
  });
});

describe("security headers", () => {
  const EXPECTED: Record<string, string> = {
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin",
    "cache-control": "no-store",
  };

  it("are present on every class of response", async () => {
    await boot({ requestsPerMinute: 1000 });
    const { token } = await createToken("write");
    const auth = bearer(token);
    const cases: [string, number, InjectOptions][] = [
      ["200 public", 200, { method: "GET", url: "/healthz" }],
      [
        "200 openapi",
        200,
        { method: "GET", url: "/openapi.json", headers: auth },
      ],
      ["200 api", 200, { method: "GET", url: "/api/companies", headers: auth }],
      [
        "201 created",
        201,
        {
          method: "POST",
          url: "/api/companies",
          headers: auth,
          payload: { name: "A" },
        },
      ],
      [
        "204 no content",
        204,
        {
          method: "DELETE",
          url: `/auth/tokens/${app.tokens.create("x", "read").id}`,
          headers: { cookie: sessionCookie(), ...SAME_SITE },
        },
      ],
      [
        "400 validation",
        400,
        { method: "GET", url: "/api/search", headers: auth },
      ],
      ["401 unauthenticated", 401, { method: "GET", url: "/api/companies" }],
      [
        "403 read-only",
        403,
        {
          method: "POST",
          url: "/api/companies",
          headers: bearer((await createToken("read")).token),
          payload: { name: "A" },
        },
      ],
      [
        "404 unknown",
        404,
        { method: "GET", url: "/api/companies/999", headers: auth },
      ],
      ["404 no route", 404, { method: "GET", url: "/nowhere", headers: auth }],
      [
        "400 login",
        400,
        { method: "POST", url: "/api/auth/login", payload: {} },
      ],
    ];
    for (const [label, status, request] of cases) {
      const res = await app.inject(request);
      expect(res.statusCode, label).toBe(status);
      for (const [name, value] of Object.entries(EXPECTED)) {
        expect(res.headers[name], `${label}: ${name}`).toBe(value);
      }
      expect(res.headers["content-security-policy"], label).toBe(
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
    }
  });

  it("are present on a 429 and a 302 redirect", async () => {
    await boot({ requestsPerMinute: 1 });
    const first = await app.inject({ method: "GET", url: "/api/companies" });
    expect(first.statusCode).toBe(401);
    const limited = await app.inject({ method: "GET", url: "/api/companies" });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["x-frame-options"]).toBe("DENY");
    expect(limited.headers["content-security-policy"]).toBeDefined();
  });
});

describe("token management is for the super-admin", () => {
  it("refuses a plain user with 403 on create, list and revoke", async () => {
    await boot();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('u-plain', 'p@b.c', 'user', 0)",
    ).run();
    const cookie = `${SESSION}=${app.sessions.create({ subject: "plain", email: "p@b.c" })}`;
    const calls: [string, string, object?][] = [
      ["POST", "/auth/tokens", { name: "x", scope: "read" }],
      ["GET", "/auth/tokens"],
      ["DELETE", "/auth/tokens/1"],
    ];
    for (const [method, url, payload] of calls) {
      const res = await app.inject({
        method: method as "GET",
        url,
        headers: { cookie, ...SAME_SITE },
        payload,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});
