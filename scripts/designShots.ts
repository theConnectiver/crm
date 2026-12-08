import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import {
  ACCOUNTS,
  DEFAULT_ADMIN_KEY,
  DEFAULT_PASSWORD,
  DEFAULT_SERVICE_TOKEN,
  type E2eAccount,
} from "../e2e/multi-user/fixture/accounts.ts";
import { startStalwartFixture } from "../e2e/multi-user/fixture/stalwart.ts";

// Regenerates the design review screenshots of docs/design/premium that need
// the real server: the deal edit window (deals/after-edit-*) and the AI access,
// connected apps, MCP address, API keys and approvals screens (ai-access/after-*).
//
//   npm run build                          # front with VITE_BACKEND=http
//   node scripts/designShots.ts [outputRoot]   # default: docs/design/premium
//
// It starts the Stalwart fixture and the server on loopback with a throwaway
// database, signs in as the one fictional identity below, seeds fictional data
// only, and shoots every width x theme at deviceScaleFactor 2.

const IDENTITY = {
  name: "Camille Martin",
  email: "camille.martin@exemple.fr",
};
const WIDTHS = [
  [360, 780],
  [390, 844],
  [430, 932],
  [1440, 900],
] as const;
const THEMES = ["light", "dark"] as const;
const AI_WIDTHS = [1440, 390];
const root = process.argv[2] ?? join(process.cwd(), "docs/design/premium");

// The fixture's super-admin account becomes the fictional identity.
const rootAccount = ACCOUNTS.find((a) => a.key === "root") as {
  -readonly [K in keyof E2eAccount]: E2eAccount[K];
};
rootAccount.name = IDENTITY.name;
rootAccount.email = IDENTITY.email;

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

const serverPort = await freePort();
const fixturePort = await freePort();
const serviceToken = DEFAULT_SERVICE_TOKEN;
const adminKey = DEFAULT_ADMIN_KEY;
const baseUrl = `http://127.0.0.1:${serverPort}`;

const fixture = await startStalwartFixture({
  host: "127.0.0.1",
  port: fixturePort,
  key: adminKey,
  password: DEFAULT_PASSWORD,
  serviceToken,
});
const serverRequire = createRequire(
  join(process.cwd(), "server", "package.json"),
);
const vapid = serverRequire("web-push").generateVAPIDKeys() as {
  publicKey: string;
  privateKey: string;
};
const dataDir = mkdtempSync(join(tmpdir(), "crm-shots-"));
const server: ChildProcess = spawn("node", ["src/index.ts"], {
  cwd: "server",
  stdio: ["ignore", "inherit", "inherit"],
  env: {
    PATH: process.env.PATH,
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: String(serverPort),
    API_PUBLIC_URL: "https://crm.example.test",
    DATABASE_PATH: join(dataDir, "crm.db"),
    ATTACHMENTS_DIR: join(dataDir, "attachments"),
    STATIC_DIR: join(process.cwd(), "dist"),
    LOG_LEVEL: "warn",
    BACKUP_INTERVAL_HOURS: "0",
    SESSION_SECRET: "design-shots-session-secret-0123456789abcdef",
    SUPER_ADMIN_EMAIL: IDENTITY.email,
    SUPER_ADMIN_ACCOUNT_ID: "acc-root",
    STALWART_URL: `http://127.0.0.1:${fixturePort}`,
    STALWART_SERVICE_TOKEN: serviceToken,
    STALWART_INTERNAL_URL: `http://127.0.0.1:${fixturePort}`,
    STALWART_ADMIN_KEY: adminKey,
    EGRESS_ALLOWED_HOSTS: "127.0.0.1",
    TRUST_PROXY: "1",
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: `mailto:${IDENTITY.email}`,
    NODE_OPTIONS: `--require=${join(process.cwd(), "e2e/multi-user/fixture/push-transport-stub.cjs")}`,
  },
});

let counter = Math.floor(Math.random() * 60000);
const address = () => `10.98.${(++counter >> 8) & 255}.${counter & 255}`;

async function waitHealthy(): Promise<void> {
  for (let i = 0; i < 150; i += 1) {
    try {
      if ((await fetch(`${baseUrl}/healthz`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("the server did not become healthy");
}

const form = (data: Record<string, string | string[]>) =>
  new URLSearchParams(
    Object.entries(data).flatMap(([k, v]) =>
      ([] as string[]).concat(v).map((x): [string, string] => [k, x]),
    ),
  ).toString();

async function newContext(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  width: number,
  height: number,
  scheme: "light" | "dark",
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    colorScheme: scheme,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": address() },
  });
  const login = await context.request.post(`${baseUrl}/api/auth/login`, {
    data: { email: IDENTITY.email, password: DEFAULT_PASSWORD },
    headers: { origin: baseUrl, "sec-fetch-site": "same-origin" },
  });
  if (!login.ok()) throw new Error(`login failed: ${login.status()}`);
  return context;
}

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>;

function apiOf(context: BrowserContext): Api {
  return async (method, path, body) => {
    const res = await context.request.fetch(`${baseUrl}${path}`, {
      method,
      data: body,
      headers: { origin: baseUrl, "sec-fetch-site": "same-origin" },
    });
    if (!res.ok())
      throw new Error(`${method} ${path}: ${res.status()} ${await res.text()}`);
    return res.status() === 204 ? null : res.json();
  };
}

async function seedAiAccess(context: BrowserContext, api: Api): Promise<void> {
  const key = (await api("POST", "/api/admin/ai-access/keys", {
    name: "Assistant de Camille",
    scope: "write",
  })) as { token: string };
  const asKey = { authorization: `Bearer ${key.token}` };
  const contact = (await api("POST", "/api/contacts", {
    first_name: "Julie",
    last_name: "Bernard",
    email_jsonb: [{ email: "julie.bernard@exemple.fr", type: "Work" }],
  })) as { id: number };
  await fetch(`${baseUrl}/api/contacts/${contact.id}`, {
    method: "DELETE",
    headers: { ...asKey, "x-forwarded-for": address() },
  });
  const company = (await api("POST", "/api/companies", {
    name: "Martin et Fils",
  })) as { id: number };
  await fetch(`${baseUrl}/api/companies/${company.id}`, {
    method: "DELETE",
    headers: { ...asKey, "x-forwarded-for": address() },
  });
  const registered = (await (
    await fetch(`${baseUrl}/oauth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": address(),
      },
      body: JSON.stringify({
        client_name: "Assistant IA",
        redirect_uris: ["http://127.0.0.1:8765/callback"],
      }),
    })
  ).json()) as { client_id: string };
  const challenge = createHash("sha256")
    .update(randomBytes(32).toString("base64url"))
    .digest("base64url");
  const scopes = ["contacts:read", "contacts:write", "mail:read", "delete"];
  const cookie = (await context.cookies())
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const res = await fetch(`${baseUrl}/oauth/consent`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie,
      origin: baseUrl,
      "sec-fetch-site": "same-origin",
      "x-forwarded-for": address(),
    },
    body:
      form({
        client_id: registered.client_id,
        redirect_uri: "http://127.0.0.1:8765/callback",
        response_type: "code",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state: "x",
        scope: scopes.join(" "),
      }) +
      "&" +
      form({ decision: "allow", grant: scopes }),
  });
  if (res.status !== 200) throw new Error(`consent failed: ${res.status}`);
}

async function seedDeal(api: Api): Promise<number> {
  const company = (await api("POST", "/api/companies", {
    name: "Martin et Fils",
  })) as { id: number };
  const deals: [string, string, number][] = [
    ["Contrat de maintenance annuel", "opportunity", 18000],
    ["Refonte du site vitrine", "proposal-sent", 9500],
    ["Formation des équipes", "opportunity", 4200],
  ];
  let first = 0;
  for (const [name, stage, amount] of deals) {
    const made = (await api("POST", "/api/deals", {
      name,
      company_id: company.id,
      stage,
      amount,
      index: 0,
    })) as { id: number };
    first ||= made.id;
  }
  return first;
}

async function shootPage(page: Page, path: string, file: string) {
  await page.goto(`${baseUrl}${path}`);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: file });
}

let code = 0;
try {
  await waitHealthy();
  mkdirSync(join(root, "deals"), { recursive: true });
  mkdirSync(join(root, "ai-access"), { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  let seeded = false;
  let dealId = 0;
  for (const [width, height] of WIDTHS) {
    for (const scheme of THEMES) {
      const context = await newContext(browser, width, height, scheme);
      const api = apiOf(context);
      if (!seeded) {
        await api("POST", "/api/admin/accounts/adopt", {
          accountIds: [],
        }).catch(() => null);
        await seedAiAccess(context, api);
        dealId = await seedDeal(api);
        seeded = true;
      }
      const page = await context.newPage();
      const tag = `${width}-${scheme}`;
      // The deal edit window.
      await page.goto(`${baseUrl}/#/deals/${dealId}/show`);
      await page.getByRole("link", { name: "Éditer" }).click();
      await page.getByLabel("Nom", { exact: false }).first().waitFor();
      // A dialog opens scaled to 95%: wait for the animation to end.
      await page.waitForTimeout(600);
      await page.screenshot({
        path: join(root, "deals", `after-edit-${tag}.png`),
      });
      if (AI_WIDTHS.includes(width)) {
        const dir = join(root, "ai-access");
        await shootPage(
          page,
          "/#/ai-access",
          join(dir, `after-ai-access-${tag}.png`),
        );
        await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
        await page.screenshot({ path: join(dir, `after-keys-${tag}.png`) });
        await shootPage(
          page,
          "/#/approvals",
          join(dir, `after-approvals-${tag}.png`),
        );
      }
      await context.close();
    }
  }
  await browser.close();
} catch (error) {
  console.error(error);
  code = 1;
} finally {
  server.kill("SIGTERM");
  await fixture.close();
  rmSync(dataDir, { recursive: true, force: true });
}
process.exit(code);
