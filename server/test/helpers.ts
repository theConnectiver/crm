import { createECDH, type ECDH } from "node:crypto";
import type { Db } from "../src/db/open.ts";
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

export const VAPID_SUBJECT = "mailto:ops@example.test";

/** Left-pads a P-256 private scalar to 32 bytes (getPrivateKey drops leading zeros). */
export function padPrivateKey(key: Buffer): Buffer {
  return Buffer.concat([Buffer.alloc(32 - key.length), key]);
}

/** Valid VAPID env triple; `ecdh` is injectable so tests can force a short scalar. */
export function vapidPair(ecdh: ECDH = createECDH("prime256v1")) {
  ecdh.generateKeys();
  return {
    VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
    VAPID_PRIVATE_KEY: padPrivateKey(ecdh.getPrivateKey()).toString(
      "base64url",
    ),
    VAPID_SUBJECT,
  };
}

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

/** Data tests are about data, not rights: a role-less user gets full rights. */
export function grantFullRightsByDefault(db: Db): void {
  db.exec(
    "update roles set is_default = 0 where is_default = 1; update roles set is_default = 1 where name = 'Standard'",
  );
}

/** The real app with no credentials: for tests of the guard itself. */
export async function makeBareApp(
  overrides: Record<string, string> = {},
  rateLimits?: Partial<RateLimitSettings>,
  extra: {
    dnsResolver?: DnsResolver;
    pushTransport?: Transport;
    /** Keep the shipped least-privilege default role (test/roles.test.ts). */
    shippedDefaultRole?: boolean;
  } = {},
) {
  const { shippedDefaultRole = false, ...appExtra } = extra;
  const config = testConfig(overrides);
  const db = openDatabase(config.databasePath);
  migrate(db);
  if (!shippedDefaultRole) {
    // Data tests are about data, not rights: a role-less user gets full rights here.
    grantFullRightsByDefault(db);
  }
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    rateLimits,
    ...appExtra,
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
  const inject = app.inject.bind(app) as (opts: object) => Promise<{
    statusCode: number;
    json: () => { pendingActionId?: number };
  }>;
  // The data tests are about data, not about the approval queue (see
  // approvals.test.ts): a held action is approved at once and the answer of
  // the replayed request stands in for the held one.
  app.inject = (async (opts: { headers?: Record<string, string> }) => {
    const res = await inject({
      ...opts,
      headers: { authorization: `Bearer ${token}`, ...opts.headers },
    });
    const held =
      res.statusCode === 202 ? res.json().pendingActionId : undefined;
    if (held === undefined) return res;
    const { store, replay } = app.approvals;
    const action = store.find(held)!;
    store.decide(held, "approved", "test");
    const out = await replay(store.principalOf(held)!, {
      method: action.method,
      url: action.url,
      body: action.body === null ? null : JSON.stringify(action.body),
    });
    return out.response;
  }) as unknown as typeof app.inject;
  return { app, db, config };
}
