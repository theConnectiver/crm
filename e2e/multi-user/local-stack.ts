import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import {
  DEFAULT_ADMIN_KEY,
  DEFAULT_PASSWORD,
  DEFAULT_SERVICE_TOKEN,
} from "./fixture/accounts.ts";
import { startStalwartFixture } from "./fixture/stalwart.ts";

// Local run without Docker: the Stalwart fixture and the server (server/, with
// the production settings of the image) on loopback, then the suite.
//
//   npm run build            # the front, with VITE_BACKEND=http
//   node e2e/multi-user/local-stack.ts [playwright args...]
//
// Docker is the real proof (CI builds the image and runs the same suite); this
// is the quick loop while writing specs. Ports are free ones picked at each run
// (E2E_SERVER_PORT / E2E_FIXTURE_PORT force them) and the session cookies go to
// a file inside the run's own data directory, so two runs never collide.

/** A free loopback port (the OS picks it; closed again right away). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });
}

const SERVER_PORT = Number(process.env.E2E_SERVER_PORT) || (await freePort());
const FIXTURE_PORT = Number(process.env.E2E_FIXTURE_PORT) || (await freePort());
const serviceToken = process.env.E2E_SERVICE_TOKEN || DEFAULT_SERVICE_TOKEN;
const key = process.env.E2E_ADMIN_KEY || DEFAULT_ADMIN_KEY;
const password = process.env.E2E_PASSWORD || DEFAULT_PASSWORD;

const fixture = await startStalwartFixture({
  host: "127.0.0.1",
  port: FIXTURE_PORT,
  key,
  password,
  serviceToken,
});
const stalwartHost = `127.0.0.1:${FIXTURE_PORT}`;
// The name the server is told to use for Stalwart. Set E2E_CRM_STALWART_HOST=localhost
// to see the egress spec fail: the fixture then sees a Host that is not the expected one.
const crmHost = process.env.E2E_CRM_STALWART_HOST ?? "127.0.0.1";
// Web Push on for this stack only. A throwaway VAPID pair made at each run (never a
// real key), and the web-push transport replaced by a stub (see the stub file for why).
const serverRequire = createRequire(
  join(process.cwd(), "server", "package.json"),
);
const vapid = serverRequire("web-push").generateVAPIDKeys() as {
  publicKey: string;
  privateKey: string;
};
const dataDir = mkdtempSync(join(tmpdir(), "crm-e2e-"));

const server: ChildProcess = spawn("node", ["src/index.ts"], {
  cwd: "server",
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    PATH: process.env.PATH,
    // NODE_ENV "test" has three effects in the server, and only these:
    //   1. the contacts client accepts plain http on STALWART_URL (config.ts ~151;
    //      the fixture speaks http on loopback);
    //   2. the login canary is off (app.ts ~93);
    //   3. the Stalwart mirror does not start automatically (app.ts ~183).
    // So this suite does not test the login canary nor the automatic mirror sync.
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: String(SERVER_PORT),
    // The address the Accès IA screen shows (the image sets it in compose.yml).
    API_PUBLIC_URL: `http://127.0.0.1:${SERVER_PORT}`,
    DATABASE_PATH: join(dataDir, "crm.db"),
    ATTACHMENTS_DIR: join(dataDir, "attachments"),
    STATIC_DIR: join(process.cwd(), "dist"),
    LOG_LEVEL: "warn",
    BACKUP_INTERVAL_HOURS: "0",
    SESSION_SECRET: "local-e2e-session-secret-0123456789abcdef",
    SUPER_ADMIN_EMAIL: "root@example.test",
    SUPER_ADMIN_ACCOUNT_ID: "acc-root",
    STALWART_URL: `http://${crmHost}:${FIXTURE_PORT}`,
    STALWART_SERVICE_TOKEN: serviceToken,
    STALWART_INTERNAL_URL: `http://${crmHost}:${FIXTURE_PORT}`,
    STALWART_ADMIN_KEY: key,
    EGRESS_ALLOWED_HOSTS: crmHost,
    TRUST_PROXY: "1",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:root@example.test",
    NODE_OPTIONS: `--require=${join(import.meta.dirname, "fixture", "push-transport-stub.cjs")}`,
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
        E2E_SESSION_FILE: join(dataDir, "sessions.json"),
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
