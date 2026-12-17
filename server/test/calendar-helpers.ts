import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";
import { testConfig, grantFullRightsByDefault } from "./helpers.ts";

/** Same-origin headers: mutations that ride on a cookie must look like the site's own. */
export const SAME_SITE = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

/**
 * The real app wired to the fake calendar server: users A and B (accounts
 * `acc-a`, `acc-b`) and the super-admin `root` (account `acc-root`).
 */
export async function makeCalendarApp(
  options: {
    rateLimits?: Parameters<typeof buildApp>[0]["rateLimits"];
    /** Key the app is configured with (default: the one the fake server accepts). */
    adminKey?: string;
    /** Stalwart accounts the CRM never adopted (no `users` row). */
    directory?: { id: string; email: string }[];
    /** DAV path segment of the Work collection, see the fake server. */
    workSegment?: (id: string) => string;
    /** Model of the assistant tasks (no network in tests). */
    assistantModel?: Parameters<typeof buildApp>[0]["assistantModel"];
    /** Extra environment variables of the config (e.g. AUTOMATION_WEBHOOK_HOSTS). */
    env?: Record<string, string>;
    /** Automation webhook transport and DNS answers (no network in tests). */
    automationTransport?: Parameters<typeof buildApp>[0]["automationTransport"];
    automationResolver?: Parameters<typeof buildApp>[0]["automationResolver"];
  } = {},
) {
  const server: FakeCalendarServer = await startFakeCalendarServer({
    accounts: ["acc-a", "acc-b", "acc-root"],
    directory: options.directory,
    workSegment: options.workSegment,
  });
  const logs: string[] = [];
  const config = testConfig({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: options.adminKey ?? server.key,
    ...options.env,
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  grantFullRightsByDefault(db);
  const app = await buildApp({
    config,
    db,
    logSink: (line) => logs.push(line),
    assistantModel: options.assistantModel,
    automationTransport: options.automationTransport,
    automationResolver: options.automationResolver,
    rateLimits: {
      requestsPerMinute: 10_000,
      authFailuresPerMinute: 10_000,
      ...options.rateLimits,
    },
  });
  const addUser = (name: string, role: "user" | "super-admin") => {
    const email = `${name}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${name}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${name}`, email })}`;
    return {
      accountId: `acc-${name}`,
      email,
      headers: { cookie, ...SAME_SITE },
    };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  return {
    app,
    db,
    server,
    logs,
    a,
    b,
    root,
    close: async () => {
      await app.close();
      db.close();
      await server.close();
    },
  };
}
