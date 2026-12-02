import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

// MAIL-AllBoxes: the super-admin sees and uses every Stalwart mailbox, present
// and future; a plain user keeps only their own (O15).

let current:
  | { app: FastifyInstance; db: Db; server: FakeMailServer }
  | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  // `contact` and `noreply` exist in Stalwart only: the CRM has no `users` row
  // for them. `directory` is shared by reference, so a test can add one later.
  const directory = [{ id: "acc-noreply", email: "noreply@example.test" }];
  const accounts = {
    ...defaultMailAccounts(),
    "acc-root": { address: "root@example.test", mailboxes: [], emails: [] },
    "acc-contact": {
      address: "Contact@Example.test",
      identities: [
        {
          id: "contact-id1",
          name: "Contact",
          email: "contact@example.test",
          textSignature: "",
          htmlSignature: "",
        },
      ],
      mailboxes: [
        {
          id: "contact-inbox",
          name: "Inbox",
          parentId: null,
          role: "inbox",
          sortOrder: 1,
          isSubscribed: true,
        },
      ],
      emails: [
        {
          id: "contact-m1",
          mailboxIds: { "contact-inbox": true },
          keywords: {},
          subject: "Quote request",
          receivedAt: "2026-11-30T10:00:00Z",
          preview: "Hello contact",
          blobId: "contact-blob1",
        },
      ],
    },
  };
  const server = await startFakeMailServer({ accounts, directory });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return { cookie, "sec-fetch-site": "same-origin" };
  };
  const a = addUser("a", "user");
  const root = addUser("root", "super-admin");
  await app.ready();
  const get = (headers: Record<string, string>, url: string) =>
    app.inject({ method: "GET", url, headers });
  return { app, db, server, directory, a, root, get };
}

const box = (id: string, path = "mailboxes") =>
  `/api/mail/accounts/${id}/${path}`;

describe("mailbox list of the super-admin", () => {
  it("lists every Stalwart account, with or without a CRM user row, one entry each, sorted by address", async () => {
    const { root, get } = await setup();

    const res = await get(root, "/api/mail/accounts");

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      { accountId: "acc-a", email: "a@example.test" },
      { accountId: "acc-b", email: "b@example.test" },
      { accountId: "acc-contact", email: "contact@example.test" },
      { accountId: "acc-noreply", email: "noreply@example.test" },
      { accountId: "acc-root", email: "root@example.test" },
    ]);
  });

  it("lists an account created in Stalwart after startup, with no change in the CRM", async () => {
    const { root, get, directory } = await setup();
    expect(
      (await get(root, "/api/mail/accounts"))
        .json()
        .map((x: { email: string }) => x.email),
    ).not.toContain("later@example.test");

    directory.push({ id: "acc-later", email: "later@example.test" });
    const res = await get(root, "/api/mail/accounts");

    expect(res.json()).toContainEqual({
      accountId: "acc-later",
      email: "later@example.test",
    });
  });

  it("shows a plain user only their own mailbox and does not read Stalwart for it", async () => {
    const { a, get, server } = await setup();

    const res = await get(a, "/api/mail/accounts");

    expect(res.json()).toEqual([
      { accountId: "acc-a", email: "a@example.test" },
    ]);
    expect(server.requests).toEqual([]);
  });

  it("answers 503, not a partial list, when Stalwart cannot be read", async () => {
    const { root, get, server } = await setup();
    server.fail(401);

    const res = await get(root, "/api/mail/accounts");

    expect(res.statusCode).toBe(503);
    expect(res.json()).not.toHaveProperty("accountId");
  });
});

describe("access to a mailbox that has no CRM user", () => {
  it("lets the super-admin read its folders and messages (200)", async () => {
    const { root, get } = await setup();

    const folders = await get(root, box("acc-contact"));
    const messages = await get(root, box("acc-contact", "messages"));

    expect(folders.statusCode).toBe(200);
    expect(folders.json()[0]).toMatchObject({ id: "contact-inbox" });
    expect(messages.statusCode).toBe(200);
    expect(messages.json().items[0]).toMatchObject({ id: "contact-m1" });
  });

  it("offers that mailbox's own sender addresses to the super-admin, for sending from it", async () => {
    const { root, get } = await setup();

    const res = await get(root, box("acc-contact", "identities"));

    expect(res.statusCode).toBe(200);
    expect(
      res.json().identities.map((i: { email: string }) => i.email),
    ).toEqual(["contact@example.test"]);
  });

  it("answers 403 to a plain user, whether the account exists or not, without reaching Stalwart", async () => {
    const { a, get, server } = await setup();

    for (const id of ["acc-contact", "acc-b", "acc-nope"]) {
      expect((await get(a, box(id))).statusCode, id).toBe(403);
      expect((await get(a, box(id, "identities"))).statusCode, id).toBe(403);
    }
    expect(server.requests).toEqual([]);
  });

  it("answers 404 to the super-admin for an account Stalwart does not know", async () => {
    const { root, get } = await setup();

    for (const path of ["mailboxes", "messages", "identities"]) {
      expect((await get(root, box("acc-nope", path))).statusCode, path).toBe(
        404,
      );
    }
  });
});
