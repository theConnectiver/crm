import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { tempDir, testConfig } from "./helpers.ts";

let db: Db;
afterEach(() => db?.close());

async function appWithFront(rateLimits?: { requestsPerMinute?: number }) {
  const dist = tempDir();
  mkdirSync(join(dist, "assets"));
  writeFileSync(
    join(dist, "index.html"),
    '<html><head><script src="./config.js"></script><script src="./assets/app.js"></script></head>shell</html>',
  );
  writeFileSync(join(dist, "assets", "app.js"), "console.log(1)");
  writeFileSync(join(dist, "manifest.json"), '{"name":"x"}');
  const config = testConfig({ STATIC_DIR: dist });
  db = openDatabase(config.databasePath);
  migrate(db);
  return buildApp({ config, db, logSink: () => {}, rateLimits });
}

describe("static front", () => {
  it("serves built files and the shell on a client route", async () => {
    const app = await appWithFront();

    const asset = await app.inject({ url: "/assets/app.js" });
    const route = await app.inject({
      url: "/contacts/42",
      headers: { accept: "text/html" },
    });

    expect(asset.body).toBe("console.log(1)");
    expect(route.statusCode).toBe(200);
    expect(route.body).toContain("shell");
    await app.close();
  });

  it("serves the web app manifest as application/manifest+json", async () => {
    const app = await appWithFront();
    const res = await app.inject({ url: "/manifest.json" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/manifest+json");
    await app.close();
  });

  it("serves the /book/ shell with absolute asset URLs so they resolve under /book/", async () => {
    const app = await appWithFront();
    const res = await app.inject({
      url: "/book/bk_abc",
      headers: { accept: "text/html" },
    });
    const other = await app.inject({
      url: "/contacts/42",
      headers: { accept: "text/html" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('"./');
    expect(res.body).not.toContain("<base");
    expect(other.body).toContain('"./');
    await app.close();
  });

  it("answers JSON 404, never the shell, for unknown /api/ and /auth/ paths", async () => {
    const app = await appWithFront();

    const api = await app.inject({
      url: "/api/contacts/1/extra/more",
      headers: { accept: "text/html" },
    });
    const auth = await app.inject({
      url: "/auth/nothing/here/deeper",
      headers: { accept: "text/html" },
    });

    for (const res of [api, auth]) {
      expect(res.statusCode).toBe(404);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.body).not.toContain("shell");
      expect(res.json().error).toBe("Not Found");
    }
    await app.close();
  });

  it("never serves a file outside the front directory through a traversal path", async () => {
    const app = await appWithFront();

    const res = await app.inject({ url: "/..%2fpackage.json" });

    expect(res.statusCode).not.toBe(200);
    expect(res.body).not.toContain('"name"');
    await app.close();
  });

  it("keeps JSON 404 for unknown non-browser requests and the API intact", async () => {
    const app = await appWithFront();

    const missing = await app.inject({ url: "/nope.json" });
    const health = await app.inject({ url: "/healthz" });

    expect(missing.statusCode).toBe(404);
    expect(missing.json().error).toBe("Not Found");
    expect(health.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("answers a rate-limited page load with a French page that reloads itself, and keeps JSON for the API", async () => {
    const app = await appWithFront({ requestsPerMinute: 1 });
    const html = { accept: "text/html" };
    await app.inject({ url: "/", headers: html });

    const page = await app.inject({ url: "/", headers: html });
    const api = await app.inject({ url: "/api/companies" });
    const script = await app.inject({ url: "/assets/app.js" });

    expect(page.statusCode).toBe(429);
    expect(page.headers["content-type"]).toMatch(/text\/html/);
    expect(page.headers["retry-after"]).toBeDefined();
    expect(page.headers["content-security-policy"]).toContain("nonce-");
    expect(page.body).toContain("Trop de requêtes");
    expect(page.body).toMatch(/http-equiv="refresh" content="\d+"/);
    expect(page.body).not.toContain("statusCode");
    expect(page.body).not.toContain("<script");
    expect(api.statusCode).toBe(429);
    expect(api.json()).toMatchObject({
      statusCode: 429,
      error: "Too Many Requests",
    });
    expect(script.statusCode).toBe(200);
    await app.close();
  });

  describe("per-address request limit", () => {
    it("never serves API data through an encoded slash under /assets", async () => {
      const app = await appWithFront({ requestsPerMinute: 5 });

      const res = await app.inject({ url: "/assets/..%2fapi/contacts" });

      expect(res.statusCode).toBe(404);
      await app.close();
    });

    const LIMIT = 5;
    const hits = async (
      app: Awaited<ReturnType<typeof appWithFront>>,
      url: string,
      n: number,
    ) => {
      const codes: number[] = [];
      for (let i = 0; i < n; i++)
        codes.push(
          (await app.inject({ url, remoteAddress: "10.0.0.9" })).statusCode,
        );
      return codes;
    };

    it("never limits GET /assets files from one address", async () => {
      const app = await appWithFront({ requestsPerMinute: LIMIT });

      const codes = await hits(app, "/assets/app.js", LIMIT * 70);

      expect(codes.every((c) => c === 200)).toBe(true);
      await app.close();
    });

    it("still limits /api from the same address after asset traffic", async () => {
      const app = await appWithFront({ requestsPerMinute: LIMIT });
      await hits(app, "/assets/app.js", LIMIT * 10);

      const codes = await hits(app, "/api/contacts", LIMIT + 3);

      expect(codes.slice(0, LIMIT)).not.toContain(429);
      expect(codes.slice(LIMIT)).toEqual([429, 429, 429]);
      await app.close();
    });

    it.each([
      "/assets/../api/contacts",
      "/assets/%2e%2e/api/contacts",
      "/assets/%2E%2E/api/contacts",
      "//api/contacts",
      "/api/contacts?x=/assets/app.js",
    ])("does not let %s escape the API limit", async (url) => {
      const app = await appWithFront({ requestsPerMinute: LIMIT });

      const codes = await hits(app, url, LIMIT + 3);

      expect(codes).toContain(429);
      await app.close();
    });
  });
});
