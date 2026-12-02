import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { DnsResolver } from "../src/net/dnsEgress.ts";
import { buildApp } from "../src/app.ts";
import { loadConfig, type Config } from "../src/config.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import type { RateLimitSettings } from "../src/security/index.ts";
import type { Transport } from "../src/push/sender.ts";

export const SESSION_SECRET = "s3cret-session-value-0123456789abcdef";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "crm-server-"));
  dirs.push(dir);
  return dir;
}

/** An override of "" removes that variable. */
export function testConfig(overrides: Record<string, string> = {}): Config {
  const env: Record<string, string | undefined> = {
    NODE_ENV: "test",
    DATABASE_PATH: join(tempDir(), "crm.db"),
    SESSION_SECRET,
    ATTACHMENTS_DIR: join(tempDir(), "attachments"),
    ...overrides,
  };
  for (const key of Object.keys(env)) if (env[key] === "") delete env[key];
  return loadConfig(env);
}

/** The real app with no credentials: for tests of the guard itself. */
export async function makeBareApp(
  overrides: Record<string, string> = {},
  rateLimits?: Partial<RateLimitSettings>,
  extra: { dnsResolver?: DnsResolver; pushTransport?: Transport } = {},
) {
  const config = testConfig(overrides);
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    rateLimits,
    ...extra,
  });
  return { app, db, config };
}

/**
 * The real app, with `inject` sending a write token by default so the data
 * tests can stay about data. Explicit headers win over the default.
 */
export async function makeApp(attachmentsMaxBytes?: number) {
  const { app, db, config } = await makeBareApp(
    attachmentsMaxBytes === undefined
      ? {}
      : { ATTACHMENTS_MAX_BYTES: String(attachmentsMaxBytes) },
  );
  const { token } = app.tokens.create("test", "write");
  const inject = app.inject.bind(app) as (opts: object) => unknown;
  app.inject = ((opts: { headers?: Record<string, string> }) =>
    inject({
      ...opts,
      headers: { authorization: `Bearer ${token}`, ...opts.headers },
    })) as typeof app.inject;
  return { app, db, config };
}
