import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../../../../../server/src/app.ts";
import { loadConfig } from "../../../../../server/src/config.ts";
import { migrate } from "../../../../../server/src/db/migrate.ts";
import { openDatabase } from "../../../../../server/src/db/open.ts";

export const MAX_ATTACHMENT_BYTES = 4096;
const SESSION_COOKIE = "__Host-crm_session";

/**
 * The real Fastify app on a throwaway SQLite file, listening on a local port, and
 * a fetch that behaves like a browser on the same origin: it keeps the
 * session cookie the server sets and sends Sec-Fetch-Site: same-origin.
 */
export async function startTestServer(
  options: {
    stalwartAdmin?: { url: string; key: string };
    extraEnv?: Record<string, string>;
  } = {},
) {
  // The server refuses WAL mode on :memory:, so the database is a temp file.
  const dir = mkdtempSync(join(tmpdir(), "crm-http-provider-"));
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_PATH: join(dir, "crm.db"),
    SESSION_SECRET: "test-session-secret-0123456789abcdef",
    ATTACHMENTS_DIR: join(dir, "attachments"),
    ATTACHMENTS_MAX_BYTES: String(MAX_ATTACHMENT_BYTES),
    ...options.extraEnv,
    ...(options.stalwartAdmin
      ? {
          STALWART_INTERNAL_URL: options.stalwartAdmin.url,
          STALWART_ADMIN_KEY: options.stalwartAdmin.key,
        }
      : {}),
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  // New accounts get the least-privilege default role (SEC-2): these tests exercise
  // data, so an admin explicitly assigns the full-rights "Standard" role to each user.
  const grantStandardRole = (email: string) =>
    db
      .prepare(
        "update users set role_id = (select id from roles where name = 'Standard') where email = ?",
      )
      .run(email);
  const app = await buildApp({ config, db, logSink: () => {} });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const baseUrl = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;

  let cookie: string | undefined;
  const browserFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("sec-fetch-site", "same-origin");
    if (cookie) headers.set("cookie", cookie);
    const response = await fetch(input, {
      ...init,
      headers,
      redirect: "manual",
    });
    for (const set of response.headers.getSetCookie()) {
      if (!set.startsWith(`${SESSION_COOKIE}=`)) continue;
      cookie = /Max-Age=0/i.test(set) ? undefined : set.split(";")[0];
    }
    return response;
  };

  return {
    baseUrl,
    fetchImpl: browserFetch,
    /** A session for another user, as a finished login would give. */
    logInAs(email: string) {
      grantStandardRole(email);
      const token = app.sessions.create({ subject: `sub-${email}`, email });
      cookie = `${SESSION_COOKIE}=${token}`;
    },
    /** Gives the "browser" a valid session, as a finished login would. */
    logIn(
      who: { subject: string; email: string } = {
        subject: "admin-sub-1",
        email: "admin@cosmohpi.com",
      },
    ) {
      // A session is only valid for a CRM user row (guard.ts): a finished login always has one.
      db.prepare(
        "insert or ignore into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
      ).run(`acc-${who.email}`, who.email);
      grantStandardRole(who.email);
      const token = app.sessions.create(who);
      cookie = `${SESSION_COOKIE}=${token}`;
    },
    /** Contacts mirror Stalwart and are read-only in the API: tests seed one directly. */
    seedContact: (
      card: {
        firstName?: string;
        lastName?: string;
        email?: string;
        /** The card's id on the fake Stalwart; random when omitted. */
        stalwartId?: string;
      } = {},
    ) =>
      Number(
        db
          .prepare(
            "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values (?, ?, ?, ?)",
          )
          .run(
            card.stalwartId ?? `seed-${Math.random()}`,
            card.firstName ?? null,
            card.lastName ?? null,
            card.email
              ? JSON.stringify([{ email: card.email, type: "Work" }])
              : null,
          ).lastInsertRowid,
      ),
    /** A CRM user row, for tests of ownership (the session user is `admin@cosmohpi.com`). */
    seedUser: (
      email: string,
      role: "super-admin" | "user" = "user",
      accountId = `acc-${email}`,
    ) => {
      const id = Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
          )
          .run(accountId, email, role).lastInsertRowid,
      );
      grantStandardRole(email);
      return id;
    },
    /** The shared address book (C4) as already migrated: contact writes need it. */
    seedSharedBook: (addressBookId: string, accountId: string) =>
      db
        .prepare(
          `insert into shared_book (id, address_book_id, account_id, name, created_at, migrated_at)
           values (1, ?, ?, 'CRM contacts', '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z')`,
        )
        .run(addressBookId, accountId),
    /** Read-only look at the database, for assertions on audit and mirror rows. */
    rows: (sql: string, ...params: unknown[]) =>
      db.prepare(sql).all(...params) as Record<string, any>[],
    hasCookie: () => cookie !== undefined,
    async close() {
      await app.close();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
