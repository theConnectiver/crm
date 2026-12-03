import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { testConfig } from "./helpers.ts";

let db: Db;
afterEach(() => db?.close());

describe("GET /healthz", () => {
  it("returns 200 with status ok", async () => {
    const config = testConfig();
    db = openDatabase(config.databasePath);
    migrate(db);
    const app = await buildApp({ config, db, logSink: () => {} });

    const response = await app.inject({ method: "GET", url: "/healthz" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });

  it("registers swagger so the OpenAPI document lists /healthz", async () => {
    const config = testConfig();
    db = openDatabase(config.databasePath);
    migrate(db);
    const app = await buildApp({ config, db, logSink: () => {} });
    await app.ready();

    const doc = app.swagger();

    expect((doc as { openapi?: string }).openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths ?? {})).toContain("/healthz");
    await app.close();
  });
});
