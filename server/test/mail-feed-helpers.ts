import { afterEach } from "vitest";
import { authorizeMailIndexer } from "../src/auth/guard.ts";
import type { Db } from "../src/db/open.ts";
import type { Clock } from "../src/mail/feed/backfill.ts";
import {
  stalwartAs,
  type StalwartAdminClient,
} from "../src/stalwart/admin/index.ts";
import { makeBareApp } from "./helpers.ts";
import {
  startFakeMailServer,
  type FakeMailServer,
  type MailAccountSeed,
} from "./fixtures/jmap-mail-server.ts";

export const START = Date.parse("2026-12-06T10:00:00Z");
export const MINUTE = 60_000;
export const DAY = 24 * 3600_000;

/** A clock that never waits: `sleep` only moves the time forward. */
export function simulatedClock(): Clock {
  let t = START;
  return {
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
}

const box = (id: string, name: string, role: string | null, order: number) => ({
  id,
  name,
  parentId: null,
  role,
  sortOrder: order,
  totalEmails: 0,
  unreadEmails: 0,
  isSubscribed: true,
});

const MAILBOXES = [
  box("a-inbox", "Inbox", "inbox", 1),
  box("a-sent", "Sent", "sent", 2),
  box("a-trash", "Trash", "trash", 3),
  box("a-drafts", "Drafts", "drafts", 4),
  box("a-junk", "Junk", "junk", 5),
  box("a-clients", "Clients", null, 6),
];

type Raw = Record<string, unknown> & {
  id: string;
  mailboxIds: Record<string, boolean>;
};

/** One fake message in the Inbox; `extra` overrides any field. */
export function email(
  id: string,
  at: number,
  extra: Record<string, unknown> = {},
): Raw {
  return {
    id,
    threadId: `t-${id}`,
    mailboxIds: { "a-inbox": true },
    keywords: {},
    from: [{ name: "Pat", email: "Pat@Example.TEST" }],
    to: [{ name: null, email: "a@example.test" }],
    subject: `Subject ${id}`,
    receivedAt: new Date(at).toISOString().replace(".000Z", "Z"),
    preview: "SECRET PREVIEW",
    hasAttachment: false,
    blobId: `b-${id}`,
    ...extra,
  };
}

export const account = (address: string, emails: Raw[]): MailAccountSeed => ({
  address,
  mailboxes: MAILBOXES,
  emails,
});

type Call = { at: number; method: string; args: Record<string, unknown> };

/**
 * The Actor of the mail indexer and an admin client that records every JMAP
 * call with the simulated time. `killOnGet: n` makes the n-th `Email/get`
 * throw ("killed"); `failAccount` makes every call for that account throw.
 */
export function recorder(
  clock: Clock,
  options: { killOnGet?: number; failAccount?: string } = {},
) {
  const actor = authorizeMailIndexer();
  const calls: Call[] = [];
  let gets = 0;
  const admin = (): StalwartAdminClient => {
    const real = stalwartAs(actor);
    return Object.freeze({
      ...real,
      mail: async (
        method: string,
        args: Parameters<StalwartAdminClient["mail"]>[1],
      ) => {
        calls.push({ at: clock.now(), method, args });
        if (
          options.failAccount !== undefined &&
          args.accountId === options.failAccount
        ) {
          throw new Error("account failed");
        }
        if (method === "Email/get" && ++gets === options.killOnGet) {
          throw new Error("killed");
        }
        return real.mail(method, args);
      },
    });
  };
  return { actor, admin, calls };
}

type Open = {
  app: { close(): Promise<unknown> };
  db: Db;
  server: FakeMailServer;
};
let open: Open[] = [];
afterEach(async () => {
  for (const t of open) {
    await t.app.close();
    t.db.close();
    await t.server.close();
  }
  open = [];
});

/** The real app on a fake Stalwart with these mail accounts. */
export async function feedSetup(accounts: Record<string, MailAccountSeed>) {
  const server = await startFakeMailServer({ accounts });
  const { app, db } = await makeBareApp({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: server.key,
  });
  open.push({ app, db, server });
  await app.ready();
  const addUser = (name: string) =>
    Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${name}`, `${name}@example.test`).lastInsertRowid,
    );
  return { app, db, server, addUser };
}

export const countRows = (db: Db, table: string, userId: number): number =>
  (
    db
      .prepare(`select count(*) n from ${table} where user_id = ?`)
      .get(userId) as { n: number }
  ).n;
