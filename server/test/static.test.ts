import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { tempDir, testConfig } from "./helpers.ts";

let db: Db;
afterEach(() => db?.close());

async function appWithFront() {
  const dist = tempDir();
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), "<html>shell</html>");
  writeFileSync(join(dist, "assets", "app.js"), "console.log(1)");
  const config = testConfig({ STATIC_DIR: dist });
  db = openDatabase(config.databasePath);
  migrate(db);
  return buildApp({ config, db, logSink: () => {} });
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
    expect(route.body).toBe("<html>shell</html>");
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
});
