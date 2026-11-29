import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { loadConfig, type Config } from "../src/config.ts";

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
