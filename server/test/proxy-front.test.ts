import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import type { RateLimitSettings } from "../src/security/index.ts";
import { makeBareApp, tempDir, testConfig } from "./helpers.ts";

let closers: Array<() => Promise<unknown> | unknown> = [];
afterEach(async () => {
  for (const close of closers.reverse()) await close();
  closers = [];
});

let lastDb: Db;

async function boot(
  env: Record<string, string>,
  rateLimits?: Partial<RateLimitSettings>,
) {
  const made = await makeBareApp(env, rateLimits);
  lastDb = made.db;
  closers.push(
    () => made.app.close(),
    () => made.db.close(),
  );
  return made.app;
}

const get = (
  app: Awaited<ReturnType<typeof boot>>,
  xff: string,
  url = "/api/companies",
  headers = {},
) =>
  app.inject({
    method: "GET",
    url,
    remoteAddress: "10.0.0.1",
    headers: { "x-forwarded-for": xff, ...headers },
  });

describe("TRUST_PROXY", () => {
  const hops = (env: Record<string, string>) =>
    loadConfig({
      DATABASE_PATH: join(tempDir(), "crm.db"),
      SESSION_SECRET: "s3cret-session-value-0123456789abcdef",
      STALWART_URL: "https://mail.test",
      ...env,
    }).trustProxy;

  it("defaults to 1 hop in production and 0 elsewhere", () => {
    expect(hops({ NODE_ENV: "production" })).toBe(1);
    expect(hops({ NODE_ENV: "development" })).toBe(0);
  });

  it("takes a hop count and refuses a boolean", () => {
    expect(hops({ NODE_ENV: "development", TRUST_PROXY: "2" })).toBe(2);
    expect(() =>
      hops({ NODE_ENV: "development", TRUST_PROXY: "true" }),
    ).toThrow(/TRUST_PROXY/);
  });

  it("with 1 hop, a forged left part of X-Forwarded-For does not change the client key", async () => {
    const app = await boot({ TRUST_PROXY: "1" }, { requestsPerMinute: 2 });
    const codes = [];
    for (const forged of ["6.6.6.1", "6.6.6.2", "6.6.6.3"])
      codes.push((await get(app, `${forged}, 1.1.1.1`)).statusCode);
    expect(codes).toEqual([401, 401, 429]);
    expect((await get(app, "2.2.2.2")).statusCode).toBe(401);
  });

  it("with 0 hops, X-Forwarded-For is ignored", async () => {
    const app = await boot({ TRUST_PROXY: "0" }, { requestsPerMinute: 2 });
    const codes = [];
    for (const xff of ["1.1.1.1", "2.2.2.2", "3.3.3.3"])
      codes.push((await get(app, xff)).statusCode);
    expect(codes).toEqual([401, 401, 429]);
  });
});

describe("per-address limiter and the event stream", () => {
  it("does not count event stream connections against the per-address budget", async () => {
    const app = await boot({ TRUST_PROXY: "0" }, { requestsPerMinute: 2 });
    for (let i = 0; i < 5; i++)
      expect((await get(app, "1.1.1.1", "/api/events")).statusCode).not.toBe(
        429,
      );
    const codes = [];
    for (let i = 0; i < 3; i++)
      codes.push((await get(app, "1.1.1.1")).statusCode);
    expect(codes).toEqual([401, 401, 429]);
  });
});

describe("bad-credential limiter behind a proxy", () => {
  it("20 bad tokens from one address block neither another address nor a valid session", async () => {
    const app = await boot({ TRUST_PROXY: "1" }, { requestsPerMinute: 1000 });
    const bad = { authorization: "Bearer crm_wrong" };
    const codes = [];
    for (let i = 0; i < 21; i++)
      codes.push((await get(app, "1.1.1.1", "/api/companies", bad)).statusCode);
    expect(codes.slice(0, 20).every((c) => c === 401)).toBe(true);
    expect(codes[20]).toBe(429);

    const otherAddress = await get(app, "2.2.2.2", "/api/companies", bad);
    expect(otherAddress.statusCode).toBe(401);

    lastDb
      .prepare(
        "insert or ignore into users (stalwart_account_id, email, role, created_at) values ('admin-sub-1', 'a@b.c', 'user', 0)",
      )
      .run();
    const cookie = `__Host-crm_session=${app.sessions.create({ subject: "admin-sub-1", email: "a@b.c" })}`;
    const session = await get(app, "3.3.3.3", "/api/companies", { cookie });
    expect(session.statusCode).toBe(200);
  });
});

async function appWithFront() {
  const dist = tempDir();
  mkdirSync(join(dist, "assets"));
  writeFileSync(
    join(dist, "index.html"),
    '<html><head><style nonce="__CSP_NONCE__"></style></head><script type="module" nonce="__CSP_NONCE__" src="./assets/app.js"></script></html>',
  );
  writeFileSync(join(dist, "assets", "app.js"), "console.log(1)");
  const config = testConfig({ STATIC_DIR: dist });
  const db: Db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({ config, db, logSink: () => {} });
  closers.push(
    () => app.close(),
    () => db.close(),
  );
  return app;
}

describe("front headers and public routes", () => {
  it("serves the shell to an unauthenticated browser route with an HTML CSP and the nonce in the page", async () => {
    const app = await appWithFront();
    const res = await app.inject({
      url: "/contacts",
      headers: { accept: "text/html" },
    });

    const csp = String(res.headers["content-security-policy"]);
    const nonce = /script-src 'self' 'nonce-([^']+)'/.exec(csp)![1];
    expect(res.statusCode).toBe(200);
    expect(csp).toContain(`style-src 'self' 'nonce-${nonce}'`);
    expect(csp).toContain("manifest-src 'self'");
    // The mail reader frames /render of the same origin, nothing else.
    expect(csp).toContain("frame-src 'self'");
    expect(csp).toContain("script-src 'self' 'nonce-");
    expect(csp).not.toMatch(/style-src[^;]*unsafe/);
    expect(csp).not.toMatch(/unsafe-/);
    expect(res.body).not.toContain("__CSP_NONCE__");
    expect(res.body.split(`nonce="${nonce}"`)).toHaveLength(3);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("uses a new nonce on every response, on / too, and never serves the raw index.html", async () => {
    const app = await appWithFront();
    const nonceOf = async (url: string) =>
      /'nonce-([^']+)'/.exec(
        String((await app.inject({ url })).headers["content-security-policy"]),
      )?.[1];
    expect(await nonceOf("/")).not.toBe(await nonceOf("/"));
    const raw = await app.inject({ url: "/index.html" });
    expect(raw.body).not.toContain("__CSP_NONCE__");
  });

  it("serves /assets/* publicly, immutable, with the plain CSP", async () => {
    const app = await appWithFront();
    const res = await app.inject({ url: "/assets/app.js" });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers["content-security-policy"]).toBe(
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
  });

  it("keeps /api protected and JSON uncached", async () => {
    const app = await appWithFront();
    const res = await app.inject({
      url: "/api/contacts",
      headers: { accept: "text/html" },
    });

    expect(res.statusCode).toBe(401);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["strict-transport-security"]).toBe("max-age=31536000");
  });
});
