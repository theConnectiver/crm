import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { buildApp } from "../src/app.ts";
import { loadConfig, type Config } from "../src/config.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";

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

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    DATABASE_PATH: join(tempDir(), "crm.db"),
    SESSION_SECRET,
    ...overrides,
  });
}

export async function makeApp() {
  const config = testConfig();
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({ config, db, logSink: () => {} });
  return { app, db };
}
