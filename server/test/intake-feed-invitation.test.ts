import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  createFeedInvitation,
  INVITATION_FEED_SUBSCRIBER,
} from "../src/intake/feedInvitation.ts";
import { record } from "../src/intake/invitationScanner.ts";
import {
  createFeedSubscribers,
  type FeedHeader,
} from "../src/mail/feed/feedSubscribers.ts";
import { testConfig } from "./helpers.ts";
import {
  defaultMailAccounts,
  FAKE_MAIL_KEY,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";

const START = Date.parse("2026-12-02T10:00:00Z");

describe("invitation consumer of the mail feed", () => {
  const dbs: Db[] = [];
  afterEach(() => {
    while (dbs.length > 0) dbs.pop()!.close();
  });

  /** The consumer with a stub scanner that records a row per handled message. */
  function setup() {
    const db = openDatabase(testConfig().databasePath);
    migrate(db);
    dbs.push(db);
    const addUser = (n: string): number =>
      Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
          )
          .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
      );
    /** `${userId}:${messageId}` pairs the stub scanner fails on. */
    const failing = new Set<string>();
    const consumer = createFeedInvitation({
      db,
      authservId: null,
      admin: () => {
        throw new Error("no JMAP in this test");
      },
      scan: async (_deps, user, messageId) => {
        if (failing.has(`${user.id}:${messageId}`)) {
          throw new Error("Stalwart unavailable");
        }
        record(db, user, messageId, { action: "skipped", reason: "stub" });
        return { action: "skipped", reason: "stub" };
      },
    });
    const subscribers = createFeedSubscribers();
    subscribers.subscribe(INVITATION_FEED_SUBSCRIBER, consumer.subscriber);
    const header = (emailId: string, inInbox = true): FeedHeader => ({
      emailId,
      fromName: "",
      fromAddress: "x@example.test",
      subject: "s",
      seen: false,
      inInbox,
    });
    const publish = (userId: number, ...headers: FeedHeader[]) =>
      subscribers.publish({
        userId,
        emailIds: headers.map((h) => h.emailId),
        headers,
      });
    const handled = (userId: number) =>
      db
        .prepare(
          "select message_id, action from intake_log where user_id = ? order by id",
        )
        .all(userId) as { message_id: string; action: string }[];
    const setSwitch = (userId: number, on: boolean) =>
      db
        .prepare(
          `insert into intake_prefs (user_id, auto_invitations) values (?, ?)
           on conflict (user_id) do update set auto_invitations = excluded.auto_invitations`,
        )
        .run(userId, on ? 1 : 0);
    return {
      db,
      addUser,
      failing,
      consumer,
      header,
      publish,
      handled,
      setSwitch,
    };
  }

  it("hands a mail that reached the Inbox to the scanner on the next pass and ignores one that did not", async () => {
    const t = setup();
    const a = t.addUser("a");

    await t.publish(a, t.header("m1"), t.header("m2", false));
    expect(t.handled(a)).toEqual([]);
    await t.consumer.processPending();

    expect(t.handled(a)).toEqual([{ message_id: "m1", action: "skipped" }]);
  });

  it("handles nothing while the switch is off and does not catch up when it is switched on again", async () => {
    const t = setup();
    const a = t.addUser("a");
    t.setSwitch(a, false);

    await t.publish(a, t.header("m1"));
    await t.consumer.processPending();
    t.setSwitch(a, true);
    await t.consumer.processPending();
    expect(t.handled(a)).toEqual([]);

    await t.publish(a, t.header("m2"));
    await t.consumer.processPending();
    expect(t.handled(a)).toEqual([{ message_id: "m2", action: "skipped" }]);
  });

  it("drops a message queued before the switch was turned off", async () => {
    const t = setup();
    const a = t.addUser("a");

    await t.publish(a, t.header("m1"));
    t.setSwitch(a, false);
    await t.consumer.processPending();
    t.setSwitch(a, true);
    await t.consumer.processPending();

    expect(t.handled(a)).toEqual([]);
  });

  it("handles nothing for a disabled account", async () => {
    const t = setup();
    const a = t.addUser("a");
    t.db.prepare("update users set disabled_at = 1 where id = ?").run(a);

    await t.publish(a, t.header("m1"));
    await t.consumer.processPending();

    expect(t.handled(a)).toEqual([]);
  });

  it("retries a failing message once per pass, gives up after five passes and goes on to the next", async () => {
    const t = setup();
    const a = t.addUser("a");
    t.failing.add(`${a}:bad`);

    await t.publish(a, t.header("bad"), t.header("good"));
    for (let pass = 0; pass < 4; pass++) await t.consumer.processPending();
    expect(t.handled(a)).toEqual([]);

    await t.consumer.processPending();
    expect(t.handled(a)).toEqual([
      { message_id: "bad", action: "failed" },
      { message_id: "good", action: "skipped" },
    ]);
  });

  it("keeps going with the other users when one user's scan fails", async () => {
    const t = setup();
    const a = t.addUser("a");
    const b = t.addUser("b");
    t.failing.add(`${a}:m1`);

    await t.publish(a, t.header("m1"));
    await t.publish(b, t.header("m1"));
    await t.consumer.processPending();

    expect(t.handled(a)).toEqual([]);
    expect(t.handled(b)).toEqual([{ message_id: "m1", action: "skipped" }]);
  });
});

describe("invitation intake on the running app", () => {
  let current:
    { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    await current?.server.close();
    current = undefined;
  });

  async function setup() {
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
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
      ).run(`acc-${n}`, email);
      db.prepare(
        "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values (?, ?, ?, ?, ?)",
      ).run(`h-${n}`, `sub-${n}`, email, START, START);
    };
    const deliver = (n: "a" | "b", id: string, seconds: number) =>
      server.account(`acc-${n}`).emails.push({
        id,
        threadId: `t-${id}`,
        mailboxIds: { [`${n}-inbox`]: true },
        keywords: {},
        from: [{ name: "Zoe", email: "zoe@client.test" }],
        to: [{ email: `${n}@example.test` }],
        subject: `Subject ${id}`,
        receivedAt: new Date(START + seconds * 1000).toISOString(),
        hasAttachment: false,
      });
    const at = (seconds: number) => {
      clock = START + seconds * 1000;
    };
    const queries = (account: string) =>
      server.requests.flatMap((r) => {
        const calls =
          (
            r.body as {
              methodCalls?: [string, Record<string, unknown>][];
            } | null
          )?.methodCalls ?? [];
        return calls.filter(
          ([m, args]) => m === "Email/query" && args.accountId === account,
        );
      }).length;
    const tick = () => app.intakeScheduler.tick();
    return { app, db, addUser, deliver, at, queries, tick };
  }

  it("reads each user's mailbox with one Email/query per tick, however many mails arrive", async () => {
    const t = await setup();
    t.addUser("a");
    t.addUser("b");
    await t.tick();
    t.deliver("a", "p1", 10);
    t.deliver("a", "p2", 11);
    t.deliver("a", "p3", 12);
    t.deliver("b", "q1", 10);
    t.deliver("b", "q2", 11);
    t.at(60);

    await t.tick();

    expect(t.queries("acc-a")).toBe(1);
    expect(t.queries("acc-b")).toBe(1);
  });

  it("keeps no cursor of its own", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "p1", 10);
    t.at(60);

    await t.tick();

    const row = t.db
      .prepare("select count(*) as n from intake_cursors")
      .get() as { n: number };
    expect(row.n).toBe(0);
  });
});

describe("invitation that arrives while the user is inactive", () => {
  const SERVER_ID = "mail.example.test";
  const AUTH = "header:Authentication-Results:asText:all";
  const ICS = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    "UID:inv-late@example.com",
    "SEQUENCE:0",
    "DTSTART:20261210T140000Z",
    "DTEND:20261210T150000Z",
    "SUMMARY:Late review",
    "ORGANIZER;CN=Alice:mailto:alice@example.com",
    "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:a@example.test",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  /** One origin in front of the mail and calendar fakes, as Stalwart is one server. */
  async function startProxy(
    mail: FakeMailServer,
    calendar: FakeCalendarServer,
  ) {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        let method = "";
        try {
          method = JSON.parse(body.toString("utf8")).methodCalls[0][0];
        } catch {
          // not JMAP
        }
        const origin =
          method.startsWith("Calendar") || (req.url ?? "").startsWith("/dav/")
            ? calendar.origin
            : mail.origin;
        const target = new URL(req.url ?? "/", origin);
        const out = http.request(
          target,
          {
            method: req.method,
            headers: { ...req.headers, host: target.host },
          },
          (answer) => {
            res.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(res);
          },
        );
        out.on("error", () => res.writeHead(502).end());
        out.end(body);
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    return {
      origin: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise<void>((r) => {
          server.closeAllConnections();
          server.close(() => r());
        }),
    };
  }

  let current:
    | {
        app: FastifyInstance;
        db: Db;
        mail: FakeMailServer;
        calendar: FakeCalendarServer;
        proxy: Awaited<ReturnType<typeof startProxy>>;
      }
    | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    await current?.proxy.close();
    await current?.mail.close();
    await current?.calendar.close();
    current = undefined;
  });

  it("adds the tentative event exactly once when the user becomes active again", async () => {
    // Arrange
    const mail = await startFakeMailServer({
      key: FAKE_MAIL_KEY,
      accounts: defaultMailAccounts(),
    });
    const calendar = await startFakeCalendarServer({
      key: FAKE_MAIL_KEY,
      accounts: ["acc-a", "acc-b"],
    });
    const proxy = await startProxy(mail, calendar);
    const config = testConfig({
      STALWART_INTERNAL_URL: proxy.origin,
      STALWART_ADMIN_KEY: FAKE_MAIL_KEY,
      STALWART_URL: `https://${SERVER_ID}`,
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
    current = { app, db, mail, calendar, proxy };
    await app.ready();
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-a', 'a@example.test', 'user', 0)",
    ).run();
    db.prepare(
      "insert into sessions (id_hash, subject, email, created_at, last_seen_at) values ('h-a', 'sub-a', 'a@example.test', ?, ?)",
    ).run(START, START);
    await app.intakeScheduler.tick();

    // Act: the session goes idle (> 30 min), the invitation arrives, a tick runs
    clock = START + 40 * 60_000;
    const account = mail.account("acc-a");
    (account.blobs ??= {})["late-blob"] = {
      type: "text/calendar",
      body: ICS,
    };
    account.emails.push({
      id: "late",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      from: [{ name: null, email: "alice@example.com" }],
      subject: "late",
      receivedAt: new Date(START + 10_000).toISOString(),
      textBody: [
        {
          partId: "1",
          blobId: "late-blob",
          type: "text/calendar",
          name: "i.ics",
        },
      ],
      [AUTH]: [`${SERVER_ID}; dkim=pass header.d=example.com`],
    });
    await app.intakeScheduler.tick();
    const whileIdle = calendar.events("acc-a").length;

    // The user comes back: the session is seen again
    db.prepare("update sessions set last_seen_at = ?").run(clock);
    await app.intakeScheduler.tick();
    await app.intakeScheduler.tick();

    // Assert
    expect(whileIdle).toBe(0);
    expect(calendar.events("acc-a")).toEqual([
      expect.objectContaining({
        uid: "inv-late@example.com",
        status: "tentative",
      }),
    ]);
  });
});
