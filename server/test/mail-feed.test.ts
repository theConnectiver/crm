import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import {
  createFeedWorker,
  FEED_TICK_MS,
  POLL_DEADLINE_MS,
} from "../src/mail/feed/feedWorker.ts";
import { mailIndexerActor } from "../src/mail/index/authorizeMailIndexer.ts";
import {
  initStalwartAdmin,
  type StalwartAdminClient,
} from "../src/stalwart/admin/index.ts";
import { createFeedSubscribers } from "../src/mail/feed/feedSubscribers.ts";
import { testConfig } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

const START = Date.parse("2026-12-02T10:00:00Z");
const ZOE = "zoe@client.test";

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  const server = await startFakeMailServer({ accounts: defaultMailAccounts() });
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

  const scope = mailScope(db);
  const at = (seconds: number) => {
    clock = START + seconds * 1000;
  };
  /** `how`: "session" (open session), "push" (subscription) or "none" (idle). */
  const addUser = (n: "a" | "b", how: "session" | "push" | "none") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    if (how === "session") {
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, ?, ?)",
      ).run(`h-${n}`, `sub-${n}`, email, START, START);
    }
    if (how === "push") {
      db.prepare(
        `insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
         values (?, ?, ?, 'k', 'a', '2026-01-01T00:00:00Z')`,
      ).run(`sub-${n}`, id, `https://web.push.apple.com/${n}`);
    }
    return id;
  };
  const deliver = (
    n: "a" | "b",
    id: string,
    seconds: number,
    extra: Record<string, unknown> = {},
  ) =>
    server.account(`acc-${n}`).emails.push({
      id,
      threadId: `t-${id}`,
      mailboxIds: { [`${n}-inbox`]: true },
      keywords: {},
      from: [{ name: "Zoe", email: ZOE }],
      to: [{ email: `${n}@example.test` }],
      subject: `Subject ${id}`,
      receivedAt: new Date(START + seconds * 1000).toISOString(),
      hasAttachment: false,
      ...extra,
    });
  const methodCalls = (account: string, method?: string) =>
    server.requests.flatMap((r) => {
      const calls =
        (r.body as { methodCalls?: [string, Record<string, unknown>][] } | null)
          ?.methodCalls ?? [];
      return calls.filter(
        ([m, args]) =>
          args.accountId === account && (method === undefined || m === method),
      );
    });
  return {
    app,
    db,
    server,
    config,
    scope,
    at,
    addUser,
    deliver,
    methodCalls,
  };
}

describe("mail feed worker", () => {
  it("indexes new mail as headers only after a first pass that only sets the cursor", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    expect(t.scope.listCorrespondents(a)).toEqual([]);
    expect(t.scope.getState(a).cursor).not.toBeNull();

    t.deliver("a", "m1", 5, { hasAttachment: true });
    t.at(15);
    await t.app.mailFeed.tick();

    expect(t.scope.getMessage(a, "m1")).toEqual({
      emailId: "m1",
      threadId: "t-m1",
      receivedAt: START + 5000,
      direction: "in",
      mailboxRole: "inbox",
      subject: "Subject m1",
      hasAttachment: true,
      senderVerified: null,
    });
    expect(t.scope.getCorrespondent(a, ZOE)?.messageCount).toBe(1);
    const forbidden = [
      "preview",
      "bodyValues",
      "textBody",
      "htmlBody",
      "bodyStructure",
      "blobId",
      "attachments",
    ];
    for (const [, args] of t.methodCalls("acc-a", "Email/get")) {
      const properties = (args.properties ?? []) as string[];
      expect(properties.length).toBeGreaterThan(0);
      expect(properties.filter((p) => forbidden.includes(p))).toEqual([]);
    }
  });

  it("does not index the same mail twice across ticks", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "m1", 5);
    t.at(15);
    await t.app.mailFeed.tick();
    t.at(30);
    await t.app.mailFeed.tick();
    expect(t.scope.getCorrespondent(a, ZOE)?.messageCount).toBe(1);
    expect(t.methodCalls("acc-a", "Email/get")).toHaveLength(1);
  });

  it("makes one Email/query per user per tick however many subscribers exist", async () => {
    const t = await setup();
    t.addUser("a", "session");
    t.addUser("b", "push");
    for (const name of ["one", "two", "three"]) {
      t.app.mailFeedSubscribers.subscribe(name, () => {});
    }
    await t.app.mailFeed.tick();
    t.deliver("a", "m1", 5);
    t.deliver("a", "m2", 6);
    t.deliver("b", "m3", 7);
    const before = {
      a: t.methodCalls("acc-a", "Email/query").length,
      b: t.methodCalls("acc-b", "Email/query").length,
    };
    t.at(15);
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-a", "Email/query").length - before.a).toBe(1);
    expect(t.methodCalls("acc-b", "Email/query").length - before.b).toBe(1);
  });

  it("hands the ids and in-memory headers to every subscriber after the upsert", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    const seen: { batch: unknown; indexed: boolean }[] = [];
    t.app.mailFeedSubscribers.subscribe("probe", (batch) => {
      seen.push({
        batch,
        indexed: t.scope.getMessage(a, "m1") !== null,
      });
    });
    await t.app.mailFeed.tick();
    t.deliver("a", "m1", 5);
    t.deliver("a", "m2", 6);
    t.at(15);
    await t.app.mailFeed.tick();
    const header = (id: string) => ({
      emailId: id,
      fromName: "Zoe",
      fromAddress: ZOE,
      subject: `Subject ${id}`,
      seen: false,
      inInbox: true,
    });
    expect(seen).toEqual([
      {
        batch: {
          userId: a,
          emailIds: ["m1", "m2"],
          headers: [header("m1"), header("m2")],
        },
        indexed: true,
      },
    ]);
    t.at(30);
    await t.app.mailFeed.tick();
    expect(seen).toHaveLength(1);
  });

  it("keeps the index and the other subscribers when one subscriber throws", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    const received: string[] = [];
    t.app.mailFeedSubscribers.subscribe("broken", () => {
      throw new Error("boom");
    });
    t.app.mailFeedSubscribers.subscribe("good", (b) => {
      received.push(...b.emailIds);
    });
    await t.app.mailFeed.tick();
    t.deliver("a", "m1", 5);
    t.at(15);
    await t.app.mailFeed.tick();
    expect(received).toEqual(["m1"]);
    expect(t.scope.getMessage(a, "m1")).not.toBeNull();
  });

  it("derives the direction from the mailbox role and skips drafts", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "in1", 5);
    t.deliver("a", "out1", 6, {
      mailboxIds: { "a-sent": true },
      from: [{ email: "a@example.test" }],
      to: [{ email: "pat@example.test" }],
    });
    t.deliver("a", "draft1", 7, { keywords: { $draft: true } });
    t.at(15);
    await t.app.mailFeed.tick();
    expect(t.scope.getMessage(a, "in1")).toMatchObject({
      direction: "in",
      mailboxRole: "inbox",
    });
    expect(t.scope.getMessage(a, "out1")).toMatchObject({
      direction: "out",
      mailboxRole: "sent",
    });
    expect(t.scope.getMessage(a, "draft1")).toBeNull();
    expect(
      t.scope.listByAddress(a, "pat@example.test").map((m) => m.emailId),
    ).toEqual(["out1"]);
  });

  it("marks incoming mail unread unless it has $seen, and never marks outgoing mail unread", async () => {
    // Arrange
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "new1", 5);
    t.deliver("a", "read1", 6, { keywords: { $seen: true } });
    t.deliver("a", "out1", 7, {
      mailboxIds: { "a-sent": true },
      from: [{ email: "a@example.test" }],
      to: [{ email: "pat@example.test" }],
    });
    t.at(15);

    // Act
    await t.app.mailFeed.tick();

    // Assert
    const flags = t.scope
      .conversationMessages(a, [ZOE, "pat@example.test"], null, 10)
      .map((m) => [m.emailId, m.unread]);
    expect(flags).toEqual([
      ["out1", false],
      ["read1", false],
      ["new1", true],
    ]);
    const counts = Object.fromEntries(
      t.scope.conversationAddresses(a).map((c) => [c.address, c.unreadCount]),
    );
    expect(counts).toEqual({ [ZOE]: 1, "pat@example.test": 0 });
  });

  it("gives a mail in several folders the role of its lowest folder id, as the backfill does", async () => {
    // Arrange
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "multi1", 5, {
      mailboxIds: { "a-inbox": true, "a-sent": true },
    });
    t.at(15);

    // Act
    await t.app.mailFeed.tick();

    // Assert
    expect(t.scope.getMessage(a, "multi1")).toMatchObject({
      direction: "in",
      mailboxRole: "inbox",
    });
  });

  it("flags a mail as in the inbox even when a folder with a lower id also holds it", async () => {
    // Arrange
    const t = await setup();
    const b = t.addUser("b", "session");
    const batches: { headers?: { emailId: string; inInbox: boolean }[] }[] = [];
    t.app.mailFeedSubscribers.subscribe("probe", (batch) => {
      batches.push(batch);
    });
    await t.app.mailFeed.tick();
    t.server.account("acc-b").emails.push({
      id: "lowfolder1",
      threadId: "t-lowfolder1",
      mailboxIds: { "b-clients": true, "b-inbox": true },
      keywords: {},
      from: [{ name: "Zoe", email: ZOE }],
      to: [{ email: "b@example.test" }],
      subject: "Both",
      receivedAt: new Date(START + 5000).toISOString(),
      hasAttachment: false,
    });
    t.at(15);

    // Act
    await t.app.mailFeed.tick();

    // Assert
    expect(t.scope.getMessage(b, "lowfolder1")?.mailboxRole).toBeNull();
    expect(batches.flatMap((x) => x.headers ?? [])).toEqual([
      expect.objectContaining({ emailId: "lowfolder1", inInbox: true }),
    ]);
  });

  it("indexes every mail within one tick of its arrival (index lag well under 20 s)", async () => {
    expect(FEED_TICK_MS).toBeLessThanOrEqual(15_000);
    const t = await setup();
    const a = t.addUser("a", "session");
    await t.app.mailFeed.tick();
    const offsets = [1, 14, 16, 29, 31, 44, 46, 59];
    const lags: number[] = [];
    for (let tick = 15; tick <= 60; tick += 15) {
      for (const o of offsets.filter((x) => x > tick - 15 && x < tick)) {
        t.deliver("a", `m${o}`, o);
      }
      t.at(tick);
      await t.app.mailFeed.tick();
      for (const o of offsets.filter((x) => x > tick - 15 && x < tick)) {
        expect(t.scope.getMessage(a, `m${o}`)).not.toBeNull();
        lags.push((tick - o) * 1000);
      }
    }
    expect(lags).toHaveLength(offsets.length);
    const p95 = [...lags].sort((x, y) => x - y)[
      Math.ceil(lags.length * 0.95) - 1
    ]!;
    expect(p95).toBeLessThan(20_000);
  });

  it("keeps indexing other users when one account fails, and retries the failed one after a backoff", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    const b = t.addUser("b", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "ma", 5);
    t.deliver("b", "mb", 5);
    t.server.breakAccount("acc-a");
    t.at(15);
    await t.app.mailFeed.tick();
    expect(t.scope.getMessage(b, "mb")).not.toBeNull();
    expect(t.scope.getMessage(a, "ma")).toBeNull();

    t.server.healAccount("acc-a");
    const asked = t.methodCalls("acc-a").length;
    t.at(20);
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-a").length).toBe(asked);
    expect(t.scope.getMessage(a, "ma")).toBeNull();

    t.at(30);
    await t.app.mailFeed.tick();
    // The failed user is retried in the best-effort lane, not awaited by the tick.
    await vi.waitFor(() => expect(t.scope.getMessage(a, "ma")).not.toBeNull());
  });

  it("does not poll users without an open session or a push subscription", async () => {
    const t = await setup();
    const b = t.addUser("b", "none");
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-b")).toHaveLength(0);

    t.db
      .prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values ('stale', 's', 'b@example.test', ?, ?)",
      )
      .run(START - 3_600_000, START - 31 * 60_000);
    t.at(15);
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-b")).toHaveLength(0);

    t.db.prepare("update sessions set last_seen_at = ?").run(START + 15_000);
    t.at(30);
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-b", "Email/query").length).toBe(0);
    expect(t.scope.getState(b).cursor).not.toBeNull();
  });

  it("does not poll a disabled user", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    t.db.prepare("update users set disabled_at = 1 where id = ?").run(a);
    await t.app.mailFeed.tick();
    expect(t.methodCalls("acc-a")).toHaveLength(0);
  });

  it("keeps two users' index and counters apart for the same correspondent", async () => {
    const t = await setup();
    const a = t.addUser("a", "session");
    const b = t.addUser("b", "session");
    await t.app.mailFeed.tick();
    t.deliver("a", "ma1", 5);
    t.deliver("a", "ma2", 6);
    t.deliver("b", "mb1", 7);
    t.at(15);
    await t.app.mailFeed.tick();
    expect(t.scope.getCorrespondent(a, ZOE)?.messageCount).toBe(2);
    expect(t.scope.getCorrespondent(b, ZOE)?.messageCount).toBe(1);
    expect(t.scope.getMessage(a, "mb1")).toBeNull();
    expect(t.scope.getMessage(b, "ma1")).toBeNull();
  });
});

describe("feed subscribers registry", () => {
  it("stops calling a subscriber once it unsubscribes, and ignores empty batches", async () => {
    const subscribers = createFeedSubscribers();
    const calls: number[] = [];
    const off = subscribers.subscribe("probe", (b) => {
      calls.push(b.emailIds.length);
    });
    await subscribers.publish({ userId: 1, emailIds: [] });
    await subscribers.publish({ userId: 1, emailIds: ["x"] });
    off();
    await subscribers.publish({ userId: 1, emailIds: ["y"] });
    expect(calls).toEqual([1]);
    expect(subscribers.size).toBe(0);
  });
});

describe("mail feed worker deadline", () => {
  const workers: { close(): Promise<void> }[] = [];
  const dbs: Db[] = [];
  afterEach(async () => {
    // close() stops the lanes after their current user; a hanging user ends at
    // its deadline, so advance the fake clock past it before the real one returns.
    const closing = Promise.all(workers.splice(0).map((w) => w.close()));
    if (vi.isFakeTimers())
      await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS * 2);
    await closing;
    vi.useRealTimers();
    for (const db of dbs.splice(0)) db.close();
  });

  it("indexes a healthy user in the same pass even when more accounts hang than there are slots", async () => {
    vi.useFakeTimers();
    const db = openDatabase(testConfig({}).databasePath);
    migrate(db);
    const scope = mailScope(db);
    const now = new Date(START);
    const cursor = JSON.stringify({ receivedAt: now.toISOString(), ids: [] });
    const add = (n: string) => {
      const id = Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
          )
          .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
      );
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, ?, ?)",
      ).run(`h-${n}`, `sub-${n}`, `${n}@example.test`, START, START);
      scope.setState(id, { cursor, backfillPos: null }, START);
      return id;
    };
    // Six hanging accounts first (more than the pool), the healthy one last.
    for (const n of ["h1", "h2", "h3", "h4", "h5", "h6"]) add(n);
    const good = add("good");
    const admin = {
      mail: async (method: string, args: { accountId: string }) => {
        if (args.accountId !== "acc-good") return new Promise<never>(() => {});
        if (method === "Email/query") return { ids: ["m1"] };
        if (method === "Mailbox/get") {
          return { list: [{ id: "inbox", name: "Inbox", role: "inbox" }] };
        }
        return {
          list: [
            {
              id: "m1",
              threadId: "t1",
              mailboxIds: { inbox: true },
              keywords: {},
              from: [{ email: ZOE }],
              to: [{ email: "good@example.test" }],
              subject: "Hello",
              receivedAt: new Date(START + 5000).toISOString(),
              hasAttachment: false,
            },
          ],
        };
      },
    } as unknown as StalwartAdminClient;
    const warnings: string[] = [];
    const worker = createFeedWorker({
      db,
      actor: mailIndexerActor(),
      admin: () => admin,
      subscribers: createFeedSubscribers(),
      log: { warn: (m) => warnings.push(m) },
    });
    workers.push(worker);
    dbs.push(db);

    const pass = worker.run(now);
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS * 3);
    await pass;

    expect(scope.getMessage(good, "m1")?.subject).toBe("Hello");
    expect(warnings).toHaveLength(6);
    expect(warnings.every((w) => w.includes("FeedDeadlineError"))).toBe(true);
  });

  function lateFixture(users: string[]) {
    const db = openDatabase(testConfig({}).databasePath);
    migrate(db);
    const scope = mailScope(db);
    const cursor = JSON.stringify({
      receivedAt: new Date(START).toISOString(),
      ids: [],
    });
    const ids = new Map<string, number>();
    for (const n of users) {
      const id = Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
          )
          .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
      );
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, ?, ?)",
      ).run(`h-${n}`, `sub-${n}`, `${n}@example.test`, START, START);
      scope.setState(id, { cursor, backfillPos: null }, START);
      ids.set(n, id);
    }
    const email = (n: string) => ({
      id: "m1",
      threadId: "t1",
      mailboxIds: { inbox: true },
      keywords: {},
      from: [{ email: ZOE }],
      to: [{ email: `${n}@example.test` }],
      subject: "Hello",
      receivedAt: new Date(START + 5000).toISOString(),
      hasAttachment: false,
    });
    const worker = (
      mail: (method: string, args: { accountId: string }) => Promise<unknown>,
    ) => {
      const w = createFeedWorker({
        db,
        actor: mailIndexerActor(),
        admin: () => ({ mail }) as unknown as StalwartAdminClient,
        subscribers: createFeedSubscribers(),
        log: { warn: () => {} },
      });
      workers.push(w);
      return w;
    };
    dbs.push(db);
    const inbox = { list: [{ id: "inbox", name: "Inbox", role: "inbox" }] };
    return { db, scope, ids, email, worker, inbox };
  }

  it("indexes a healthy user within the lag budget while more than eight accounts keep hanging", async () => {
    vi.useFakeTimers();
    const hangers = Array.from({ length: 10 }, (_, i) => `h${i}`);
    const f = lateFixture([...hangers, "good"]);
    let hasMail = false;
    const worker = f.worker(async (method, args) => {
      if (args.accountId !== "acc-good") return new Promise<never>(() => {});
      if (method === "Email/query") return { ids: hasMail ? ["m1"] : [] };
      if (method === "Mailbox/get") return f.inbox;
      return { list: [f.email("good")] };
    });
    // First pass: every account is new, so the hangers all time out once.
    const first = worker.run(new Date(START));
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS * 4);
    await first;

    hasMail = true;
    const second = worker.run(new Date(START + 60_000));
    await vi.advanceTimersByTimeAsync(1);
    await second;

    expect(f.scope.getMessage(f.ids.get("good")!, "m1")?.subject).toBe("Hello");
  });

  it("writes nothing for an account that answers after its deadline", async () => {
    vi.useFakeTimers();
    const f = lateFixture(["slow"]);
    const before = f.scope.getState(f.ids.get("slow")!);
    let release: (value: unknown) => void = () => {};
    const worker = f.worker(async (method) => {
      if (method === "Email/query") return { ids: ["m1"] };
      if (method === "Mailbox/get") return f.inbox;
      return new Promise((resolve) => (release = resolve));
    });
    const pass = worker.run(new Date(START));
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS + 1);
    await pass;

    release({ list: [f.email("slow")] });
    await vi.advanceTimersByTimeAsync(1_000);

    const id = f.ids.get("slow")!;
    expect(f.scope.getMessage(id, "m1")).toBeNull();
    expect(f.scope.getState(id)).toEqual(before);
  });

  it("makes no further admin call or write after close, even for a queued failing user", async () => {
    vi.useFakeTimers();
    const f = lateFixture(["f1", "f2", "f3"]);
    const calls: string[] = [];
    let hang = true;
    const worker = f.worker(async (method, args) => {
      calls.push(args.accountId);
      if (hang) return new Promise<never>(() => {});
      if (method === "Email/query") return { ids: ["m1"] };
      if (method === "Mailbox/get") return f.inbox;
      return { list: [f.email("f2")] };
    });
    // First pass: every account times out once and is backed off.
    const first = worker.run(new Date(START));
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS * 4);
    await first;
    calls.length = 0;
    // Later pass: the three failing users queue on the best-effort lane.
    await worker.run(new Date(START + 10 * 60_000));
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(["acc-f1"]);

    hang = false;
    const closing = worker.close();
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS * 4);
    await closing;
    await worker.run(new Date(START + 20 * 60_000));
    await vi.advanceTimersByTimeAsync(POLL_DEADLINE_MS);

    expect(calls).toEqual(["acc-f1"]);
    for (const n of ["f1", "f2", "f3"]) {
      expect(f.scope.getMessage(f.ids.get(n)!, "m1")).toBeNull();
    }
  });
});

describe("mail feed cached admin client", () => {
  const sessionFetches = (t: Awaited<ReturnType<typeof setup>>) =>
    t.server.requests.filter((r) => r.url === "/jmap/session").length;

  it("reuses one JMAP session across ticks", async () => {
    const t = await setup();
    t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.at(15);
    await t.app.mailFeed.tick();
    t.at(30);
    await t.app.mailFeed.tick();

    expect(sessionFetches(t)).toBe(1);
  });

  it("rebuilds the client when the admin configuration is initialised again", async () => {
    const t = await setup();
    t.addUser("a", "session");
    await t.app.mailFeed.tick();
    t.at(15);
    await t.app.mailFeed.tick();
    expect(sessionFetches(t)).toBe(1);

    initStalwartAdmin(t.config.stalwartAdmin);
    t.at(30);
    await t.app.mailFeed.tick();

    expect(sessionFetches(t)).toBe(2);
  });
});
