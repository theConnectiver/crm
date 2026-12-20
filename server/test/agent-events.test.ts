// AI-1: the agent events feed (wait_for_events). Three guarantees: a resolved
// approval comes back with its outcome, new mail becomes an event for its user
// only, and no record event reaches a user who may not read the record.

import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { makeBareApp, testConfig } from "./helpers.ts";
import { makeContactsApp } from "./contacts-helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

const START = Date.parse("2026-12-06T10:00:00Z");

type FeedAnswer = { events: Record<string, unknown>[]; nextCursor: string };

const feed = async (
  app: FastifyInstance,
  headers: Record<string, string>,
  cursor?: string,
): Promise<FeedAnswer> => {
  const res = await app.inject({
    method: "GET",
    url: `/api/agent-events?wait_seconds=0${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    headers,
  });
  expect(res.statusCode).toBe(200);
  return res.json() as FeedAnswer;
};

describe("agent events: approvals", () => {
  const open: Awaited<ReturnType<typeof makeContactsApp>>[] = [];
  afterEach(async () => {
    while (open.length) await open.pop()!.close();
  });

  const setup = async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const company = (
      await ctx.app.inject({
        method: "POST",
        url: "/api/companies",
        headers: ctx.root.headers,
        payload: { name: "Acme" },
      })
    ).json() as { id: number };
    const before = await feed(ctx.app, ctx.root.headers);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${company.id}`,
      headers: ctx.tokenHeaders,
    });
    expect(held.statusCode).toBe(202);
    const pendingActionId = (held.json() as { pendingActionId: number })
      .pendingActionId;
    return { ctx, before, pendingActionId };
  };

  it("an approved held action comes back as an event with its outcome", async () => {
    const { ctx, before, pendingActionId } = await setup();
    const approved = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(approved.statusCode).toBe(200);
    const after = await feed(ctx.app, ctx.root.headers, before.nextCursor);
    const event = after.events.find((e) => e["kind"] === "approval");
    expect(event).toMatchObject({
      kind: "approval",
      approvalId: pendingActionId,
      decision: "approved",
      outcome: "executed",
      resultStatus: 200,
    });
  });

  it("a rejected held action comes back as an event without a result", async () => {
    const { ctx, before, pendingActionId } = await setup();
    const rejected = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${pendingActionId}/reject`,
      headers: ctx.root.headers,
    });
    expect(rejected.statusCode).toBe(200);
    const after = await feed(ctx.app, ctx.root.headers, before.nextCursor);
    const event = after.events.find((e) => e["kind"] === "approval");
    expect(event).toMatchObject({
      kind: "approval",
      approvalId: pendingActionId,
      decision: "rejected",
    });
    expect(event).not.toHaveProperty("outcome");
    expect(event).not.toHaveProperty("resultStatus");
  });
});

describe("agent events: new mail", () => {
  let current:
    { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    await current?.server.close();
    current = undefined;
  });

  it("new mail received becomes a mail event for its user only", async () => {
    const server = await startFakeMailServer({
      accounts: defaultMailAccounts(),
    });
    const config = testConfig({
      STALWART_INTERNAL_URL: server.origin,
      STALWART_ADMIN_KEY: server.key,
    });
    const db = openDatabase(config.databasePath);
    migrate(db);
    let clock = START;
    const app = await buildApp({
      config,
      db,
      logSink: () => {},
      now: () => clock,
    });
    current = { app, db, server };
    await app.ready();
    const addUser = (n: "a" | "b") => {
      const email = `${n}@example.test`;
      const id = Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
          )
          .run(`acc-${n}`, email).lastInsertRowid,
      );
      const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
      return { id, headers: { cookie } };
    };
    const a = addUser("a");
    const b = addUser("b");

    const before = await feed(app, a.headers);
    // The first pass only sets the feed cursor; mail delivered after it is new.
    await app.mailFeed.tick();
    server.account("acc-a").emails.push({
      id: "m1",
      threadId: "t-m1",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      from: [{ name: "Zoe", email: "zoe@client.test" }],
      to: [{ email: "a@example.test" }],
      subject: "Subject m1",
      receivedAt: new Date(START + 5000).toISOString(),
      hasAttachment: false,
    });
    clock = START + 15_000;
    await app.mailFeed.tick();

    const after = await feed(app, a.headers, before.nextCursor);
    const event = after.events.find((e) => e["kind"] === "mail");
    expect(event).toMatchObject({
      kind: "mail",
      emailId: "m1",
      subject: "Subject m1",
      from: "zoe@client.test",
    });

    // Another user's feed never carries it.
    const other = await feed(app, b.headers, before.nextCursor);
    expect(other.events.filter((e) => e["kind"] === "mail")).toEqual([]);
  });
});

describe("agent events: record rights", () => {
  let current: { app: FastifyInstance; db: Db } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    current = undefined;
  });

  it("sends no record event for a record the user may not read", async () => {
    const { app, db } = await makeBareApp(
      {},
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db };
    const addUser = (n: string, role: "user" | "super-admin") => {
      const email = `${n}@example.test`;
      const id = Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
          )
          .run(`acc-${n}`, email, role).lastInsertRowid,
      );
      const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
      return {
        id,
        headers: {
          cookie,
          origin: "http://localhost:80",
          "sec-fetch-site": "same-origin",
        },
      };
    };
    const root = addUser("root", "super-admin");
    const a = addUser("a", "user");
    const b = addUser("b", "user");
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada')",
    ).run();
    await app.ready();

    const before = await feed(app, a.headers);
    const created = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: a.headers,
      payload: { text: "new", contact_id: 1 },
    });
    expect(created.statusCode).toBe(201);
    const taskId = (created.json() as { id: number }).id;

    // The owner gets the event.
    const mine = await feed(app, a.headers, before.nextCursor);
    expect(mine.events).toContainEqual(
      expect.objectContaining({
        kind: "record",
        entity: "tasks",
        recordId: taskId,
        action: "create",
      }),
    );

    // A role limited to its own tasks never sees another user's record event.
    const roleId = Number(
      db
        .prepare(
          "insert into roles (name, permissions, created_at) values (?, ?, 0)",
        )
        .run("limited", JSON.stringify({ tasks: { read: "own" } }))
        .lastInsertRowid,
    );
    db.prepare("update users set role_id = ? where id = ?").run(roleId, b.id);
    const theirs = await feed(app, b.headers, before.nextCursor);
    expect(theirs.events.filter((e) => e["kind"] === "record")).toEqual([]);

    // The super-admin reads every record, so their feed carries it.
    const all = await feed(app, root.headers, before.nextCursor);
    expect(all.events).toContainEqual(
      expect.objectContaining({
        kind: "record",
        entity: "tasks",
        recordId: taskId,
      }),
    );
  });
});
