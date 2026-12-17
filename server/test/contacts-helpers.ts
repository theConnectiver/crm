import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import {
  FAKE_TOKEN,
  startFakeJmapServer,
  type FakeJmapOptions,
} from "./fixtures/jmap-server.ts";
import { testConfig, grantFullRightsByDefault } from "./helpers.ts";

export const ADMIN_KEY = "adm-key-contacts-test.secret/=";
export const SHARED_BOOK = "ab2";
const SAME_SITE = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

/**
 * The real app wired to the fake JMAP server, with the shared address book
 * already migrated (C4), users A, B and the super-admin `root`, and an API token.
 */
export async function makeContactsApp(
  options: FakeJmapOptions & {
    /**
     * `false`: a fresh install. The shared book does not exist yet, and the
     * service token is configured so that the first write can prepare it.
     */
    bookReady?: boolean;
  } = {},
) {
  const { bookReady = true, ...fake } = options;
  const server = await startFakeJmapServer({ adminKey: ADMIN_KEY, ...fake });
  const config = testConfig({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: ADMIN_KEY,
    ...(bookReady
      ? {}
      : {
          STALWART_SERVICE_TOKEN: FAKE_TOKEN,
          STALWART_URL: server.origin,
          EGRESS_ALLOWED_HOSTS: server.host,
        }),
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  grantFullRightsByDefault(db);
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    rateLimits: { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  });
  if (bookReady) {
    db.prepare(
      `insert into shared_book (id, address_book_id, account_id, name, created_at, migrated_at)
       values (1, ?, 'g', 'CRM contacts', '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z')`,
    ).run(SHARED_BOOK);
  }
  const addUser = (name: string, role: "user" | "super-admin") => {
    const email = `${name}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${name}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${name}`, email })}`;
    return { email, headers: { cookie, ...SAME_SITE } };
  };
  const root = addUser("root", "super-admin");
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const token = app.tokens.create("test", "write").token;
  await app.ready();
  /** Put a card in the fake server and in the mirror, as the sync would. */
  const seedContact = (first: string, last: string, email: string) => {
    const stalwartId = server.seed(
      {
        "@type": "Card",
        version: "1.0",
        name: {
          "@type": "Name",
          components: [
            { "@type": "NameComponent", kind: "given", value: first },
            { "@type": "NameComponent", kind: "surname", value: last },
          ],
        },
        emails: { e1: { "@type": "EmailAddress", address: email } },
      },
      SHARED_BOOK,
    );
    const info = db
      .prepare(
        `insert into contact_refs (stalwart_id, address_book_id, first_name, last_name, email_jsonb)
         values (?, ?, ?, ?, ?)`,
      )
      .run(
        stalwartId,
        SHARED_BOOK,
        first,
        last,
        JSON.stringify([{ email, type: "Other" }]),
      );
    const id = Number(info.lastInsertRowid);
    rebuildAddresses(db, id, JSON.stringify([{ email, type: "Other" }]));
    return { id, stalwartId };
  };
  return {
    app,
    db,
    server,
    root,
    a,
    b,
    tokenHeaders: { authorization: `Bearer ${token}` },
    seedContact,
    close: async () => {
      await app.close();
      db.close();
      await server.close();
    },
  };
}
