import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { makeBareApp } from "./helpers.ts";
import {
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
let fake: FakeMailServer | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await fake?.close();
  fake = undefined;
  current = undefined;
});

async function setup(overrides: Record<string, string> = {}) {
  const { app, db } = await makeBareApp(overrides, {
    requestsPerMinute: 10_000,
    authFailuresPerMinute: 10_000,
  });
  current = { app, db };
  const login = (n: string) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run(`acc-${n}`, email);
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      cookie: `${SESSION_COOKIE}=${token}`,
      "sec-fetch-site": "same-origin",
    } as Record<string, string>;
  };
  const a = login("a");
  const b = login("b");
  await app.ready();
  // Records the existing tests link to (ids 7 and 12) and one of each other type.
  db.prepare(
    "insert into contact_refs (id, stalwart_id, first_name) values (1, 's1', 'C')",
  ).run();
  db.prepare(
    "insert into tasks (id, contact_id, text) values (7, 1, 't')",
  ).run();
  db.prepare(
    "insert into contact_notes (id, contact_id, text) values (12, 1, 'n')",
  ).run();
  db.prepare(
    "insert into deals (id, name, stage) values (5, 'D', 'lead')",
  ).run();
  // Message m1 is in A's index, message b1 in B's: the index is per user.
  const idOf = (n: string) =>
    (
      db
        .prepare("select id from users where email = ?")
        .get(`${n}@example.test`) as { id: number }
    ).id;
  mailScope(db).upsertMessages(idOf("a"), [indexed("m1")]);
  mailScope(db).upsertMessages(idOf("b"), [indexed("b1")]);
  const send = (
    headers: Record<string, string>,
    method: "GET" | "POST" | "DELETE",
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, headers, payload: payload as object });
  return { db, a, b, send };
}

const indexed = (id: string): MailRow => ({
  emailId: id,
  threadId: `t-${id}`,
  receivedAt: 1000,
  direction: "in",
  mailboxRole: "inbox",
  subject: `subject ${id}`,
  hasAttachment: false,
  senderVerified: true,
  parties: [{ role: "from", address: "pat@example.test" }],
});

const base = "/api/mail/accounts/acc-a";
const body = {
  messageId: "m1",
  threadId: "t1",
  entityType: "task",
  entityId: 7,
};

describe("mail links", () => {
  it("applies the migration", async () => {
    const { db } = await setup();
    const row = db
      .prepare("select name from sqlite_master where name = 'mail_links'")
      .get();
    expect(row).toBeTruthy();
  });

  it("creates, lists by message and by entity, and deletes a link", async () => {
    const { a, send } = await setup();

    const created = await send(a, "POST", `${base}/links`, body);
    const again = await send(a, "POST", `${base}/links`, body);
    const byMessage = await send(a, "GET", `${base}/messages/m1/links`);
    const byEntity = await send(
      a,
      "GET",
      `${base}/links?entityType=task&entityId=7`,
    );
    const removed = await send(
      a,
      "DELETE",
      `${base}/links/${created.json().id}`,
    );
    const after = await send(a, "GET", `${base}/messages/m1/links`);

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      account_id: "acc-a",
      message_id: "m1",
      thread_id: "t1",
      entity_type: "task",
      entity_id: 7,
    });
    expect(again.json().id).toBe(created.json().id);
    expect(byMessage.json().links).toHaveLength(1);
    expect(byEntity.json().links).toHaveLength(1);
    expect(removed.statusCode).toBe(204);
    expect(after.json().links).toEqual([]);
  });

  it("hides a user's links from another user and refuses to delete them", async () => {
    const { a, b, send } = await setup();
    const created = await send(a, "POST", `${base}/links`, body);
    const id = created.json().id;

    const listed = await send(
      b,
      "GET",
      `/api/mail/accounts/acc-b/messages/m1/links`,
    );
    const byEntity = await send(
      b,
      "GET",
      `/api/mail/accounts/acc-b/links?entityType=task&entityId=7`,
    );
    const deleted = await send(
      b,
      "DELETE",
      `/api/mail/accounts/acc-b/links/${id}`,
    );
    const otherAccount = await send(b, "GET", `${base}/messages/m1/links`);
    const stillThere = await send(a, "GET", `${base}/messages/m1/links`);

    expect(listed.json().links).toEqual([]);
    expect(byEntity.json().links).toEqual([]);
    expect(deleted.statusCode).toBe(404);
    expect(otherAccount.statusCode).toBe(403);
    expect(stillThere.json().links).toHaveLength(1);
  });

  it("answers 404 when deleting a link twice and 400 on an unknown entity type", async () => {
    const { a, send } = await setup();
    const id = (await send(a, "POST", `${base}/links`, body)).json().id;
    await send(a, "DELETE", `${base}/links/${id}`);

    const twice = await send(a, "DELETE", `${base}/links/${id}`);
    const bad = await send(a, "POST", `${base}/links`, {
      ...body,
      entityType: "x",
    });

    expect(twice.statusCode).toBe(404);
    expect(bad.statusCode).toBe(400);
  });

  it("writes an audit row on create and on delete", async () => {
    const { db, a, send } = await setup();
    const id = (await send(a, "POST", `${base}/links`, body)).json().id;
    await send(a, "DELETE", `${base}/links/${id}`);

    const rows = db
      .prepare(
        "select action, actor, record_id from audit_log where entity = 'mail_links' order by id",
      )
      .all();

    expect(rows).toEqual([
      { action: "create", actor: "session:a@example.test", record_id: id },
      { action: "delete", actor: "session:a@example.test", record_id: id },
    ]);
  });
});

describe("mail links of a note", () => {
  it("lets only the mailbox owner link, find and unlink a note made from a mail", async () => {
    const { a, b, send } = await setup();
    const noteBody = { ...body, entityType: "note", entityId: 12 };

    const created = await send(a, "POST", `${base}/links`, noteBody);
    const byOwner = await send(
      a,
      "GET",
      `${base}/links?entityType=note&entityId=12`,
    );
    const byOther = await send(
      b,
      "GET",
      `/api/mail/accounts/acc-b/links?entityType=note&entityId=12`,
    );
    const createInForeignMailbox = await send(
      b,
      "POST",
      `${base}/links`,
      noteBody,
    );

    expect(created.statusCode).toBe(201);
    expect(Object.keys(created.json()).sort()).toEqual([
      "account_id",
      "created_at",
      "entity_id",
      "entity_type",
      "id",
      "message_id",
      "thread_id",
    ]);
    expect(byOwner.json().links).toHaveLength(1);
    expect(byOther.json().links).toEqual([]);
    expect(createInForeignMailbox.statusCode).toBe(403);
  });
});

describe("mail link guards (INT-9b)", () => {
  const count = (db: Db, table: string) =>
    (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;

  it.each([
    ["task", 7],
    ["note", 12],
    ["deal", 5],
    ["contact", 1],
  ])("links the caller's own message to an existing %s", async (type, id) => {
    const { a, send } = await setup();

    const res = await send(a, "POST", `${base}/links`, {
      messageId: "m1",
      entityType: type,
      entityId: id,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ entity_type: type, entity_id: id });
  });

  it.each(["task", "note", "deal", "contact"])(
    "answers 404 and stores nothing for an unknown %s",
    async (type) => {
      const { db, a, send } = await setup();

      const res = await send(a, "POST", `${base}/links`, {
        messageId: "m1",
        entityType: type,
        entityId: 999,
      });

      expect(res.statusCode).toBe(404);
      expect(count(db, "mail_links")).toBe(0);
      expect(
        db
          .prepare(
            "select count(*) as n from audit_log where entity = 'mail_links'",
          )
          .get(),
      ).toEqual({ n: 0 });
    },
  );

  it("answers 404 for a message that is in neither the index nor Stalwart", async () => {
    const { db, a, send } = await setup();

    const res = await send(a, "POST", `${base}/links`, {
      ...body,
      messageId: "ghost",
    });

    expect(res.statusCode).toBe(404);
    expect(count(db, "mail_links")).toBe(0);
  });

  it("answers 404 for a message that only another user has, on either account", async () => {
    const { db, a, b, send } = await setup();

    const aWithBsMail = await send(a, "POST", `${base}/links`, {
      ...body,
      messageId: "b1",
    });
    const bWithAsMail = await send(
      b,
      "POST",
      "/api/mail/accounts/acc-b/links",
      { ...body, messageId: "m1" },
    );

    expect(aWithBsMail.statusCode).toBe(404);
    expect(bWithAsMail.statusCode).toBe(404);
    expect(count(db, "mail_links")).toBe(0);
  });

  it("gives the same answer for a foreign message and an unknown record", async () => {
    const { a, send } = await setup();

    const foreignMail = await send(a, "POST", `${base}/links`, {
      ...body,
      messageId: "b1",
    });
    const unknownRecord = await send(a, "POST", `${base}/links`, {
      ...body,
      entityId: 999,
    });

    expect(foreignMail.json()).toEqual(unknownRecord.json());
  });

  it("links another user's task: records are shared by every user", async () => {
    const { db, b, send } = await setup();
    // Task 7 exists and was not made by B: B may still link their own mail to it.
    const res = await send(b, "POST", "/api/mail/accounts/acc-b/links", {
      messageId: "b1",
      entityType: "task",
      entityId: 7,
    });

    expect(res.statusCode).toBe(201);
    expect(count(db, "mail_links")).toBe(1);
  });

  describe("with Stalwart reachable (index lag)", () => {
    const stalwartSetup = async () => {
      fake = await startFakeMailServer({});
      return setup({
        STALWART_INTERNAL_URL: fake.origin,
        STALWART_ADMIN_KEY: fake.key,
      });
    };

    it("links a message Stalwart has but the index does not know yet", async () => {
      const { a, send } = await stalwartSetup();

      const res = await send(a, "POST", `${base}/links`, {
        ...body,
        messageId: "a-m1",
      });

      expect(res.statusCode).toBe(201);
    });

    it("answers 404 for a message absent from both the index and Stalwart", async () => {
      const { db, a, send } = await stalwartSetup();

      const res = await send(a, "POST", `${base}/links`, {
        ...body,
        messageId: "ghost",
      });

      expect(res.statusCode).toBe(404);
      expect(count(db, "mail_links")).toBe(0);
    });

    it("still refuses another user's account before looking at the mail", async () => {
      const { db, a, send } = await stalwartSetup();

      const res = await send(a, "POST", "/api/mail/accounts/acc-b/links", {
        ...body,
        messageId: "b-m1",
      });

      expect(res.statusCode).toBe(403);
      expect(count(db, "mail_links")).toBe(0);
    });
  });
});
