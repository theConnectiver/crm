import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_ADMIN_KEY, DEFAULT_PASSWORD } from "./fixture/accounts.ts";
import { startStalwartFixture } from "./fixture/stalwart.ts";

// Local run without Docker: the Stalwart fixture and the server (server/, with
// the production settings of the image) on loopback, then the suite.
//
//   npm run build            # the front, with VITE_BACKEND=http
//   node e2e/multi-user/local-stack.ts [playwright args...]
//
// Docker is the real proof (CI builds the image and runs the same suite); this
// is the quick loop while writing specs. Set E2E_BASE_URL / E2E_FIXTURE_URL
// only if the default ports (3000, 8081) are taken.

const SERVER_PORT = 3000;
const FIXTURE_PORT = 8081;
const key = process.env.E2E_ADMIN_KEY || DEFAULT_ADMIN_KEY;
const password = process.env.E2E_PASSWORD || DEFAULT_PASSWORD;

const fixture = await startStalwartFixture({
  host: "127.0.0.1",
  port: FIXTURE_PORT,
  key,
  password,
});
const stalwartHost = `127.0.0.1:${FIXTURE_PORT}`;
// The name the server is told to use for Stalwart. Set E2E_CRM_STALWART_HOST=localhost
// to see the egress spec fail: the fixture then sees a Host that is not the expected one.
const crmHost = process.env.E2E_CRM_STALWART_HOST ?? "127.0.0.1";
const dataDir = mkdtempSync(join(tmpdir(), "crm-e2e-"));

const server: ChildProcess = spawn("node", ["src/index.ts"], {
  cwd: "server",
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    PATH: process.env.PATH,
    NODE_ENV: "production",
    HOST: "127.0.0.1",
    PORT: String(SERVER_PORT),
    DATABASE_PATH: join(dataDir, "crm.db"),
    ATTACHMENTS_DIR: join(dataDir, "attachments"),
    STATIC_DIR: join(process.cwd(), "dist"),
    LOG_LEVEL: "warn",
    BACKUP_INTERVAL_HOURS: "0",
    SESSION_SECRET: "local-e2e-session-secret-0123456789abcdef",
    SUPER_ADMIN_EMAIL: "root@example.test",
    SUPER_ADMIN_ACCOUNT_ID: "acc-root",
    STALWART_URL: "https://stalwart-fixture",
    STALWART_INTERNAL_URL: `http://${crmHost}:${FIXTURE_PORT}`,
    STALWART_ADMIN_KEY: key,
    EGRESS_ALLOWED_HOSTS: crmHost,
    TRUST_PROXY: "1",
  },
});

async function ready(): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${SERVER_PORT}/healthz`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("the server did not become healthy");
}

let code = 1;
try {
  await ready();
  const tests = spawn(
    "npx",
    [
      "playwright",
      "test",
      "--config",
      "playwright.multiuser.config.ts",
      ...process.argv.slice(2),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        E2E_BASE_URL: `http://127.0.0.1:${SERVER_PORT}`,
        E2E_FIXTURE_URL: `http://127.0.0.1:${FIXTURE_PORT}`,
        E2E_EXPECTED_STALWART_HOST: stalwartHost,
        E2E_PASSWORD: password,
        // Lets a spec seed rows the Stalwart fixture cannot provide (contacts).
        E2E_DATABASE_PATH: join(dataDir, "crm.db"),
      },
    },
  );
  code = await new Promise<number>((resolve) =>
    tests.on("exit", (status) => resolve(status ?? 1)),
  );
} finally {
  server.kill("SIGTERM");
  await fixture.close();
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(code);
