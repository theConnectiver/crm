import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { inspect } from "node:util";
import { ESLint } from "eslint";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { makeTestActor } from "./actor-factory.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import * as admin from "../src/stalwart/admin/index.ts";
import {
  toAdminErrorEnvelope,
  stalwartAs,
} from "../src/stalwart/admin/index.ts";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "./fixtures/stalwart-admin-server.ts";
import { testConfig } from "./helpers.ts";

const SRC = join(import.meta.dirname, "..", "src");
// A key that Stalwart would refuse, so the fake server answers 401 and echoes
// the credential it received: the worst case for a leak.
const KEY = "adm-key-WRONG.q9/Z+7=secret-value-0123";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
const sources = walk(SRC).filter((f) => f.endsWith(".ts"));
const rel = (file: string) => relative(SRC, file).replaceAll("\\", "/");
const filesMatching = (pattern: RegExp) =>
  sources
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map(rel)
    .sort();

describe("no export gives access to the administration key (import test)", () => {
  it("the public module exports exactly the reviewed names", () => {
    expect(Object.keys(admin).sort()).toEqual(
      [
        "ADMIN_OBJECT_NAMES",
        "EgressBlockedError",
        "JmapAuthError",
        "JmapHttpError",
        "JmapMethodError",
        "JmapNetworkError",
        "JmapProtocolError",
        "JmapSetError",
        "JmapTimeoutError",
        "STALWART_CAPABILITY",
        "StalwartAdminConfigError",
        "StalwartAdminKeyRefusedError",
        "StalwartAdminNotConfiguredError",
        "initStalwartAdmin",
        "stalwartAs",
        "toAdminErrorEnvelope",
      ].sort(),
    );
  });

  it("only config.ts and the admin folder import the key box", () => {
    expect(
      filesMatching(/stalwart\/admin\/key(\.ts)?"|from "\.\/key\.ts"/),
    ).toEqual(["config.ts", "stalwart/admin/client.ts"]);
    expect(filesMatching(/unwrapAdminKey/)).toEqual([
      "stalwart/admin/client.ts",
      "stalwart/admin/key.ts",
    ]);
  });

  it("the placement lint rule catches every import form, including the bypasses", async () => {
    const eslint = new ESLint({ cwd: join(import.meta.dirname, "..", "..") });
    const lint = async (code: string, file = "server/src/records/probe.ts") => {
      const [result] = await eslint.lintText(code, { filePath: file });
      return result!.messages
        .filter((m) => m.severity === 2)
        .map((m) => m.ruleId);
    };
    const imports = "no-restricted-imports";
    const syntax = "no-restricted-syntax";
    const cases: [string, string | undefined, string][] = [
      ['import { isMintedActor } from "../auth/actor";', undefined, imports],
      ['import { issueActor } from "../auth/actor.js";', undefined, imports],
      ['import { issueActor } from "../auth/actor.ts";', undefined, imports],
      ['export { issueActor } from "../auth/actor.ts";', undefined, imports],
      ['export * from "../stalwart/admin/key";', undefined, imports],
      [
        'import * as k from "../stalwart/admin/key.js"; console.error(k["unwrap" + "AdminKey"]);',
        undefined,
        imports,
      ],
      [
        'const k = await import("../stalwart/admin/key.ts"); console.error(k);',
        undefined,
        syntax,
      ],
      [
        'const k = await import("../stalwart/admin/" + name); console.error(k);',
        undefined,
        syntax,
      ],
      // authorizeOperator (auth/guard): nobody but book-cli.ts
      [
        'import { authorizeOperator } from "../auth/guard.ts";',
        undefined,
        imports,
      ],
      [
        'import { authorizeOperator } from "../auth/guard";',
        "server/src/stalwart/probe.ts",
        imports,
      ],
      [
        'export { authorizeOperator } from "../auth/guard.js";',
        undefined,
        imports,
      ],
      [
        'import { authorizeOperator } from "./guard.ts"; console.error(authorizeOperator);',
        "server/src/auth/probe.ts",
        imports,
      ],
      [
        'import { authorizeOperator } from "../../auth/guard.ts";',
        "server/src/stalwart/admin/probe.ts",
        imports,
      ],
      [
        'import { authorizeOperator } from "./auth/guard.ts";',
        "server/src/config.ts",
        imports,
      ],
      [
        'const o = await import("../auth/guard.ts"); console.error(o);',
        undefined,
        syntax,
      ],
      // issueActor: nobody but auth/guard.ts
      [
        'import { issueActor } from "./actor.ts"; console.error(issueActor);',
        "server/src/auth/probe.ts",
        imports,
      ],
      [
        'import { issueActor } from "../auth/actor.ts"; console.error(issueActor);',
        "server/src/stalwart/admin/probe.ts",
        imports,
      ],
      // auth cannot import the key box
      [
        'import { AdminKey } from "../stalwart/admin/key.ts"; console.error(AdminKey);',
        "server/src/auth/probe.ts",
        imports,
      ],
      // config cannot import actor, nor unwrap the key
      [
        'import { issueActor } from "./auth/actor.ts"; console.error(issueActor);',
        "server/src/config.ts",
        imports,
      ],
      [
        'import { unwrapAdminKey } from "./stalwart/admin/key.ts"; console.error(unwrapAdminKey);',
        "server/src/config.ts",
        imports,
      ],
    ];
    for (const [code, file, ruleId] of cases) {
      const ids = await lint(code, file);
      expect(ids, code).toContain(ruleId);
    }
    // book-cli.ts is the one file allowed to import it, and keeps the other rules.
    const cli = "server/src/stalwart/book-cli.ts";
    expect(
      await lint(
        'import { authorizeOperator } from "../auth/guard.ts"; console.error(authorizeOperator);',
        cli,
      ),
    ).toEqual([]);
    expect(
      await lint(
        'import { issueActor } from "../auth/actor.ts"; console.error(issueActor);',
        cli,
      ),
    ).toContain(imports);
    // Tests may not use authorizeOperator either (they use makeTestActor).
    expect(
      await lint(
        'import { authorizeOperator } from "../src/auth/guard.ts"; console.error(authorizeOperator);',
        "server/test/probe.test.ts",
      ),
    ).toContain(imports);
    // An inline disable comment has no effect in server/src.
    expect(
      await lint(
        '// eslint-disable-next-line no-restricted-imports\nimport { issueActor } from "../auth/actor.ts"; console.error(issueActor);',
      ),
    ).toContain(imports);
    // The owning folders may import them.
    expect(
      await lint(
        'import { AdminKey } from "./key.ts"; console.error(AdminKey);',
        "server/src/stalwart/admin/probe.ts",
      ),
    ).toEqual([]);
    expect(
      await lint(
        'import { isMintedActor } from "./actor.ts"; console.error(isMintedActor);',
        "server/src/auth/probe.ts",
      ),
    ).toEqual([]);
    // The guard itself may issue an Actor.
    expect(
      await lint(
        'import { issueActor } from "./actor.ts"; console.error(issueActor);',
        "server/src/auth/guard.ts",
      ),
    ).toEqual([]);
    expect(
      await lint(
        'import { AdminKey, redactAdminKey } from "./stalwart/admin/key.ts"; console.error(AdminKey, redactAdminKey);',
        "server/src/config.ts",
      ),
    ).toEqual([]);
  });

  it("only config.ts reads the key variable", () => {
    expect(filesMatching(/STALWART_ADMIN_KEY/)).toEqual(["config.ts"]);
  });

  it("only book-cli.ts uses authorizeOperator", () => {
    expect(
      filesMatching(/\bauthorizeOperator\b/).filter(
        (f) => f !== "auth/guard.ts",
      ),
    ).toEqual(["stalwart/book-cli.ts"]);
  });

  it("only files under push/ use authorizePushPoller", () => {
    expect(
      filesMatching(/\bauthorizePushPoller\b/).filter(
        (f) => f !== "auth/guard.ts" && !f.startsWith("push/"),
      ),
    ).toEqual([]);
  });

  it("only files under intake/ use authorizeIntakeScanner", () => {
    expect(
      filesMatching(/\bauthorizeIntakeScanner\b/).filter(
        (f) => f !== "auth/guard.ts" && !f.startsWith("intake/"),
      ),
    ).toEqual([]);
  });

  it("only files under push/ use pushPollerAdmin or import push/poller", () => {
    expect(
      filesMatching(/\bpushPollerAdmin\b|\bpush\/poller\b/).filter(
        (f) => !f.startsWith("push/"),
      ),
    ).toEqual([]);
  });

  it("only the guard produces an Actor", () => {
    expect(filesMatching(/\bissueActor\b/)).toEqual([
      "auth/actor.ts",
      "auth/guard.ts",
    ]);
  });

  it("the configured key prints as [REDACTED] in JSON, strings and inspect", () => {
    const config = testConfig({
      STALWART_INTERNAL_URL: "http://127.0.0.1:1",
      STALWART_ADMIN_KEY: KEY,
    });

    for (const text of [
      JSON.stringify(config),
      String(config.stalwartAdmin!.key),
      `${config.stalwartAdmin!.key}`,
      inspect(config, { depth: 6 }),
      JSON.stringify(config.secretValues),
    ]) {
      expect(text).not.toContain(KEY);
    }
    expect(JSON.stringify(config.stalwartAdmin)).toContain("[REDACTED]");
  });
});

describe("no export gives access to the administration key (type test)", () => {
  it("names that unwrap the key are not exported, and an Actor cannot be forged", () => {
    type Exported = keyof typeof admin;
    const unwrapNotExported: "unwrapAdminKey" extends Exported ? false : true =
      true;
    const boxNotExported: "AdminKey" extends Exported ? false : true = true;
    expect([unwrapNotExported, boxNotExported]).toEqual([true, true]);

    // @ts-expect-error a plain object is not an Actor
    const call = () => stalwartAs({ subject: "u", role: "user" });
    expect(call).toThrow();
    // @ts-expect-error the key is not an Actor either
    expect(() => stalwartAs(KEY)).toThrow();
    expect(() => stalwartAs(makeTestActor())).toThrow(/not configured/);
  });
});

describe("the administration key stays out of logs, responses and SQLite", () => {
  let db: Db | undefined;
  let fake: FakeAdminServer | undefined;
  afterEach(async () => {
    db?.close();
    db = undefined;
    await fake?.close();
    fake = undefined;
  });

  async function run() {
    fake = await startFakeAdminServer({ echoKeyInErrors: true });
    const config = testConfig({
      STALWART_INTERNAL_URL: fake.origin,
      STALWART_ADMIN_KEY: KEY,
    });
    db = openDatabase(config.databasePath);
    migrate(db);
    const lines: string[] = [];
    const app = await buildApp({
      config,
      db,
      logSink: (line) => lines.push(line),
    });
    app.get(
      "/api/probe-admin",
      { config: { policy: "session-or-token" } },
      async (_request, reply) => {
        try {
          const { list } = await stalwartAs(makeTestActor()).get(
            "x:Domain",
            null,
          );
          return { count: list.length };
        } catch (error) {
          const envelope = toAdminErrorEnvelope(error);
          return reply.code(envelope.error.httpStatus).send(envelope);
        }
      },
    );
    const { token } = app.tokens.create("probe", "write");
    const headers = { authorization: `Bearer ${token}` };
    const bodies: string[] = [];
    for (const url of [
      "/api/probe-admin",
      "/api/probe-admin",
      "/healthz",
      "/api/does-not-exist",
    ]) {
      const response = await app.inject({ method: "GET", url, headers });
      bodies.push(
        `${response.statusCode} ${JSON.stringify(response.headers)} ${response.body}`,
      );
    }
    // Worst case for the log masker: the key itself handed to the logger.
    app.log.info({ leaked: KEY, box: config.stalwartAdmin!.key }, `key ${KEY}`);
    app.log.error(new Error(`failed with ${KEY}`));
    await app.close();
    return { config, lines, bodies };
  }

  it("is absent from the logs, raw or JSON-escaped", async () => {
    const { lines } = await run();

    const output = lines.join("");
    expect(output).toContain("administration key");
    expect(output).toContain("[REDACTED]");
    expect(output).not.toContain(KEY);
    expect(output).not.toContain(JSON.stringify(KEY).slice(1, -1));
  });

  it("is absent from HTTP responses, errors included", async () => {
    const { bodies } = await run();

    expect(bodies[0]).toMatch(/^503 /);
    expect(bodies[0]).toContain("key_refused");
    expect(bodies[1]).toContain("key_refused");
    for (const body of bodies) expect(body).not.toContain(KEY);
    // The fake server echoed the key in its 401 body: it did not come through.
    expect(fake!.authFailures).toBe(1);
  });

  it("is absent from the SQLite file", async () => {
    const { config } = await run();

    const dir = dirname(config.databasePath);
    const files = readdirSync(dir).filter((n) => n.startsWith("crm.db"));
    expect(files.length).toBeGreaterThan(0);
    let total = 0;
    for (const name of files) {
      const bytes = readFileSync(join(dir, name));
      total += bytes.length;
      expect(bytes.includes(Buffer.from(KEY))).toBe(false);
    }
    expect(total).toBeGreaterThan(0);
  });
});
