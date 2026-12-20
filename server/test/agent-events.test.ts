// AI-1: the agent events feed (wait_for_events). Three guarantees: a resolved
// approval comes back with its outcome, new mail becomes an event for its user
// only, and no record event reaches a user who may not read the record.

import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  MAX_GLOBAL_WAITERS,
  MAX_WAITERS_PER_USER,
} from "../src/agentEvents/routes.ts";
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

/** An OAuth access token of the user, limited to the given scopes. */
const mintOAuthHeaders = (
  app: FastifyInstance,
  db: Db,
  email: string,
  scopes: string[],
): Record<string, string> => {
  const user = db.prepare("select id from users where email = ?").get(email) as {
    id: number;
  };
  const clientId = app.oauth.registerClient({
    clientName: "agent-events-test",
    redirectUris: ["https://client.example/cb"],
  })!.clientId;
  const verifier = "v".repeat(50);
  const code = app.oauth.createGrantWithCode({
    userId: user.id,
    clientId,
    scopes: scopes as never,
    resource: null,
    codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
    redirectUri: "https://client.example/cb",
    actor: "test",
  });
  const set = app.oauth.exchangeCode({
    code,
    clientId,
    redirectUri: "https://client.example/cb",
    codeVerifier: verifier,
  });
  if (typeof set === "string") throw new Error(set);
  return { authorization: `Bearer ${set.accessToken}` };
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

  it("user B never sees user A's approval", async () => {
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
    const before = await feed(ctx.app, ctx.a.headers);
    // User A asks for a sensitive delete through an OAuth grant: the held
    // action belongs to A, and only A's own session may decide it (another
    // user's session reads as not found, approvals.test.ts).
    const token = mintOAuthHeaders(ctx.app, ctx.db, ctx.a.email, [
      "companies:write",
      "delete",
    ]);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${company.id}`,
      headers: token,
    });
    expect(held.statusCode).toBe(202);
    const pendingActionId = (held.json() as { pendingActionId: number })
      .pendingActionId;
    const approved = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${pendingActionId}/approve`,
      headers: ctx.a.headers,
    });
    expect(approved.statusCode).toBe(200);

    // The owner of the held action gets the event.
    const mine = await feed(ctx.app, ctx.a.headers, before.nextCursor);
    expect(mine.events).toContainEqual(
      expect.objectContaining({
        kind: "approval",
        approvalId: pendingActionId,
        decision: "approved",
      }),
    );
    // Another user's feed never carries it.
    const theirs = await feed(ctx.app, ctx.b.headers, before.nextCursor);
    expect(theirs.events.filter((e) => e["kind"] === "approval")).toEqual([]);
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

describe("agent events: OAuth scopes", () => {
  const open: Awaited<ReturnType<typeof makeContactsApp>>[] = [];
  afterEach(async () => {
    while (open.length) await open.pop()!.close();
  });

  it("a scope-limited reader gets no event outside its scopes", async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const before = await feed(ctx.app, ctx.a.headers);
    // A contact event inside the grant's scopes, a task event outside them.
    const contact = await ctx.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: ctx.a.headers,
      payload: { first_name: "Ada", last_name: "Lovelace" },
    });
    expect(contact.statusCode).toBe(201);
    const contactId = (contact.json() as { id: number }).id;
    const task = await ctx.app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: ctx.a.headers,
      payload: { text: "new", contact_id: contactId },
    });
    expect(task.statusCode).toBe(201);
    const taskId = (task.json() as { id: number }).id;

    // An OAuth grant of user A limited to contacts:read: the route names no
    // particular scope, so this token may long-poll...
    const token = mintOAuthHeaders(ctx.app, ctx.db, ctx.a.email, [
      "contacts:read",
    ]);
    const res = await ctx.app.inject({
      method: "GET",
      url: `/api/agent-events?wait_seconds=0&cursor=${encodeURIComponent(before.nextCursor)}`,
      headers: token,
    });
    expect(res.statusCode).toBe(200);
    const answer = res.json() as FeedAnswer;
    const records = answer.events.filter((e) => e["kind"] === "record");
    // ...and each event is still filtered by the grant's scopes: the contact
    // event is inside them...
    expect(records).toContainEqual(
      expect.objectContaining({
        kind: "record",
        entity: "contacts",
        recordId: contactId,
      }),
    );
    // ...and the task event is outside them.
    expect(records.filter((e) => e["entity"] !== "contacts")).toEqual([]);
    expect(records.filter((e) => e["recordId"] === taskId)).toEqual([]);
    expect(/^\d+$/.test(answer.nextCursor)).toBe(true);
  });

  it("refuses a scope-less OAuth token before any long-poll wait", async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const token = mintOAuthHeaders(ctx.app, ctx.db, ctx.a.email, []);
    const started = Date.now();
    const res = await ctx.app.inject({
      method: "GET",
      url: "/api/agent-events?wait_seconds=30",
      headers: token,
    });
    expect(res.statusCode).toBe(403);
    // Refused in the guard: the 30 s long-poll wait never happens.
    expect(Date.now() - started).toBeLessThan(10_000);
  });
});

describe("agent events: cursor", () => {
  let current: { app: FastifyInstance; db: Db } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    current = undefined;
  });

  const setup = async () => {
    const { app, db } = await makeBareApp(
      {},
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db };
    const email = "a@example.test";
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run("acc-a", email);
    const headers = {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: "acc-a", email })}`,
      origin: "http://localhost:80",
      "sec-fetch-site": "same-origin",
    };
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada')",
    ).run();
    await app.ready();
    const newTask = async (text: string) => {
      const res = await app.inject({
        method: "POST",
        url: "/api/tasks",
        headers,
        payload: { text, contact_id: 1 },
      });
      expect(res.statusCode).toBe(201);
      return (res.json() as { id: number }).id;
    };
    const maxId = () =>
      Number(
        (
          db
            .prepare("select coalesce(max(id), 0) as id from agent_events")
            .get() as { id: number }
        ).id,
      );
    return { app, headers, newTask, maxId };
  };

  it("rejects a cursor beyond Number.MAX_SAFE_INTEGER with 400", async () => {
    const { app, headers, newTask } = await setup();
    await newTask("t1");
    // 1e21 in digits: Number(cursor) would stringify back as "1e+21".
    const huge = await app.inject({
      method: "GET",
      url: "/api/agent-events?wait_seconds=0&cursor=1000000000000000000000",
      headers,
    });
    expect(huge.statusCode).toBe(400);
    const overMax = await app.inject({
      method: "GET",
      url: `/api/agent-events?wait_seconds=0&cursor=${Number.MAX_SAFE_INTEGER + 1}`,
      headers,
    });
    expect(overMax.statusCode).toBe(400);
  });

  it("clamps a cursor above the current max id and skips no future event", async () => {
    const { app, headers, newTask, maxId } = await setup();
    await newTask("t1");
    const max = maxId();
    const clamped = await app.inject({
      method: "GET",
      url: `/api/agent-events?wait_seconds=0&cursor=${max + 1000}`,
      headers,
    });
    expect(clamped.statusCode).toBe(200);
    const answer = clamped.json() as FeedAnswer;
    expect(answer.events).toEqual([]);
    // A plain integer string, never an exponential one.
    expect(answer.nextCursor).toBe(String(max));
    expect(/^\d+$/.test(answer.nextCursor)).toBe(true);

    // An event that arrives after the clamped cursor is still delivered.
    const taskId = await newTask("t2");
    const after = await feed(app, headers, answer.nextCursor);
    expect(after.events).toContainEqual(
      expect.objectContaining({
        kind: "record",
        entity: "tasks",
        recordId: taskId,
      }),
    );
  });
});

describe("agent events: waiter caps", () => {
  let current: { app: FastifyInstance; db: Db } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    current = undefined;
  });

  const setup = async (users: number) => {
    const { app, db } = await makeBareApp(
      {},
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db };
    const addUser = (n: string) => {
      const email = `${n}@example.test`;
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
      ).run(`acc-${n}`, email);
      const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
      return { cookie };
    };
    const made = Array.from({ length: users }, (_, i) => addUser(`u${i}`));
    await app.ready();
    return { app, users: made };
  };

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it(
    "answers at once when the per-user waiter cap is reached",
    async () => {
      const { app, users } = await setup(1);
      const url = "/api/agent-events?wait_seconds=3";
      const waiting = Array.from({ length: MAX_WAITERS_PER_USER }, () =>
        app.inject({ method: "GET", url, headers: users[0] }),
      );
      // Let the waiters take their slots.
      await wait(500);
      const started = Date.now();
      const over = await app.inject({
        method: "GET",
        url,
        headers: users[0],
      });
      const elapsed = Date.now() - started;
      expect(over.statusCode).toBe(200);
      // Capped: answered at once, not after the 3 s wait.
      expect(elapsed).toBeLessThan(1500);
      const answer = over.json() as FeedAnswer;
      expect(answer.events).toEqual([]);
      expect(/^\d+$/.test(answer.nextCursor)).toBe(true);
      for (const res of await Promise.all(waiting)) {
        expect(res.statusCode).toBe(200);
      }
    },
    20_000,
  );

  it(
    "answers at once when the global waiter cap is reached",
    async () => {
      // Enough users x per-user waiters to saturate the global cap, plus one
      // fresh user whose only possible refusal is the global cap.
      const holders = Math.ceil(MAX_GLOBAL_WAITERS / MAX_WAITERS_PER_USER);
      const { app, users } = await setup(holders + 1);
      const url = "/api/agent-events?wait_seconds=3";
      const waiting: Promise<unknown>[] = [];
      for (const user of users.slice(0, holders)) {
        for (let i = 0; i < MAX_WAITERS_PER_USER; i++) {
          waiting.push(app.inject({ method: "GET", url, headers: user }));
        }
      }
      // Let the waiters take their slots.
      await wait(800);
      const probe = users[holders];
      const started = Date.now();
      const over = await app.inject({
        method: "GET",
        url,
        headers: probe,
      });
      const elapsed = Date.now() - started;
      expect(over.statusCode).toBe(200);
      // Capped: answered at once, not after the 3 s wait.
      expect(elapsed).toBeLessThan(1500);
      for (const res of (await Promise.all(waiting)) as { statusCode: number }[]) {
        expect(res.statusCode).toBe(200);
      }
    },
    30_000,
  );
});
