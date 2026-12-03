import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { testConfig } from "./helpers.ts";

const TOKEN = "stalwart-token-ABC.def/ghi+jkl=";
let db: Db;
afterEach(() => db?.close());

describe("structured logs", () => {
  it("never contain a value configured as secret", async () => {
    const config = testConfig({
      STALWART_SERVICE_TOKEN: TOKEN,
    });
    db = openDatabase(config.databasePath);
    migrate(db);
    const lines: string[] = [];
    const app = await buildApp({ config, db, logSink: (l) => lines.push(l) });

    app.log.info(
      { leaked: TOKEN, nested: { v: config.stalwartServiceToken } },
      `x ${config.sessionSecret}`,
    );
    app.log.error(new Error(`failed with ${TOKEN}`));
    await app.inject({
      method: "GET",
      url: "/healthz",
      headers: {
        authorization: `Bearer ${TOKEN}`,
        cookie: `sid=${config.sessionSecret}`,
      },
    });
    await app.close();

    const output = lines.join("");
    expect(output.length).toBeGreaterThan(0);
    for (const secret of config.secretValues) {
      expect(output).not.toContain(secret);
      expect(output).not.toContain(JSON.stringify(secret).slice(1, -1));
    }
    expect(output).toContain("[REDACTED]");
  });

  it("emits one JSON object per line", async () => {
    const config = testConfig();
    db = openDatabase(config.databasePath);
    migrate(db);
    const lines: string[] = [];
    const app = await buildApp({ config, db, logSink: (l) => lines.push(l) });
    app.log.info("hello");
    await app.close();
    for (const line of lines.join("").trim().split("\n")) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });
});
