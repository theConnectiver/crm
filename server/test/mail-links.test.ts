import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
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
  const send = (
    headers: Record<string, string>,
    method: "GET" | "POST" | "DELETE",
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, headers, payload: payload as object });
  return { db, a, b, send };
}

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
