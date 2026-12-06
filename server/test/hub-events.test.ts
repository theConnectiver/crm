import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createEventBus, type EventClient } from "../src/hub/eventBus.ts";
import { HEARTBEAT_MS } from "../src/hub/eventsRoute.ts";
import { mailChangedFor } from "../src/hub/events.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { testConfig } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
const streams: { close: () => void }[] = [];
afterEach(async () => {
  while (streams.length) streams.pop()!.close();
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

const ME = "me@example.test";
const PAT = "pat@example.test";
const SAM = "sam@example.test";
const STRANGER = "stranger@nowhere.test";

const inbound = (id: string, from: string): MailRow => ({
  emailId: id,
  threadId: `t-${id}`,
  receivedAt: 1000,
  direction: "in",
  mailboxRole: "inbox",
  subject: `SECRET SUBJECT ${id}`,
  hasAttachment: false,
  senderVerified: null,
  parties: [
    { role: "from", address: from },
    { role: "to", address: ME },
  ],
});

async function setup(heartbeatMs?: number) {
  const config = testConfig();
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    rateLimits: { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
    eventsHeartbeatMs: heartbeatMs,
  });
  current = { app, db };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return { id, email, token, cookie: `${SESSION_COOKIE}=${token}` };
  };
  const a = user("a");
  const b = user("b");
  let n = 0;
  const contact = (first: string, ...emails: string[]) => {
    n += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values (?, ?, 'X', ?)",
        )
        .run(`s${n}`, first, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  await app.ready();
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const port = Number(new URL(address).port);
  /** Index mail for a user, then announce it as the feed worker does. */
  const feed = async (userId: number, rows: MailRow[]) => {
    mailScope(db).upsertMessages(userId, rows);
    await app.mailFeedSubscribers.publish({
      userId,
      emailIds: rows.map((r) => r.emailId),
    });
  };
  return { app, db, port, a, b, contact, feed };
}

type Stream = {
  status: number;
  text: () => string;
  closed: Promise<void>;
  waitFor: (needle: string) => Promise<void>;
  close: () => void;
};

/** Open GET /api/events on a real socket; resolves with the status line and a reader. */
function open(port: number, cookie?: string): Promise<Stream> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: "127.0.0.1",
        port,
        path: "/api/events",
        headers: cookie ? { cookie } : {},
      },
      (res) => {
        let body = "";
        const waiters: { needle: string; done: () => void }[] = [];
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          body += chunk;
          for (const w of [...waiters]) {
            if (body.includes(w.needle)) {
              waiters.splice(waiters.indexOf(w), 1);
              w.done();
            }
          }
        });
        const closed = new Promise<void>((r) => {
          res.on("close", () => r());
          res.on("error", () => r());
        });
        const stream: Stream = {
          status: res.statusCode ?? 0,
          text: () => body,
          closed,
          waitFor: (needle) =>
            body.includes(needle)
              ? Promise.resolve()
              : new Promise((done) => waiters.push({ needle, done })),
          close: () => req.destroy(),
        };
        streams.push(stream);
        resolve(stream);
      },
    );
    req.on("error", reject);
  });
}

const eventsIn = (text: string) =>
  text
    .split("\n")
    .filter((l) => l.startsWith("data: "))
    .map((l) => JSON.parse(l.slice(6)) as Record<string, unknown>);

describe("event bus", () => {
  const client = (log: string[], name: string): EventClient => ({
    send: (frame) => log.push(`${name}:${frame}`),
    close: () => log.push(`${name}:closed`),
  });

  it("delivers a frame only to the connections of the user it is published for", () => {
    // Arrange
    const bus = createEventBus();
    const log: string[] = [];
    bus.add(1, client(log, "a1"));
    bus.add(2, client(log, "b1"));
    // Act
    bus.publish(1, "frame");
    // Assert
    expect(log).toEqual(["a1:frame"]);
  });

  it("closes the oldest connection when a user opens a fourth", () => {
    // Arrange
    const bus = createEventBus();
    const log: string[] = [];
    for (const name of ["c1", "c2", "c3"]) bus.add(1, client(log, name));
    // Act
    bus.add(1, client(log, "c4"));
    bus.publish(1, "f");
    // Assert
    expect(log).toEqual(["c1:closed", "c2:f", "c3:f", "c4:f"]);
    expect(bus.count(1)).toBe(3);
  });

  it("stops sending to a connection once it is unregistered", () => {
    const bus = createEventBus();
    const log: string[] = [];
    const off = bus.add(1, client(log, "c1"));
    off();
    bus.publish(1, "f");
    expect(log).toEqual([]);
    expect(bus.count(1)).toBe(0);
  });
});

describe("mail.changed payload", () => {
  it("names the contact ids of the counterparts and nothing else", async () => {
    // Arrange
    const { db, a, contact } = await setup();
    const pat = contact("Pat", PAT);
    mailScope(db).upsertMessages(a.id, [inbound("m1", PAT)]);
    // Act
    const event = mailChangedFor(db, a.id, ["m1"]);
    // Assert
    expect(event).toEqual({
      type: "mail.changed",
      contactIds: [pat],
      unknown: false,
    });
    expect(JSON.stringify(event)).not.toMatch(/SECRET|example\.test/);
  });

  it("flags an unknown sender without naming the address", async () => {
    const { db, a, contact } = await setup();
    const sam = contact("Sam", SAM);
    mailScope(db).upsertMessages(a.id, [
      inbound("m1", STRANGER),
      inbound("m2", SAM),
    ]);
    const event = mailChangedFor(db, a.id, ["m1", "m2"]);
    expect(event).toEqual({
      type: "mail.changed",
      contactIds: [sam],
      unknown: true,
    });
    expect(JSON.stringify(event)).not.toContain("nowhere");
  });

  it("uses the recipients of an outbound message, not the sender", async () => {
    const { db, a, contact } = await setup();
    const pat = contact("Pat", PAT);
    mailScope(db).upsertMessages(a.id, [
      {
        ...inbound("m1", ME),
        direction: "out",
        mailboxRole: "sent",
        parties: [
          { role: "from", address: ME },
          { role: "to", address: PAT },
        ],
      },
    ]);
    expect(mailChangedFor(db, a.id, ["m1"])).toEqual({
      type: "mail.changed",
      contactIds: [pat],
      unknown: false,
    });
  });

  it("returns nothing for an id the user does not own", async () => {
    const { db, a, b, contact } = await setup();
    contact("Pat", PAT);
    mailScope(db).upsertMessages(a.id, [inbound("m1", PAT)]);
    expect(mailChangedFor(db, b.id, ["m1"])).toBeNull();
  });

  it("falls back to unknown with no ids when too many contacts changed", async () => {
    const { db, a, contact } = await setup();
    const rows: MailRow[] = [];
    for (let i = 0; i < 51; i += 1) {
      contact(`C${i}`, `c${i}@example.test`);
      rows.push(inbound(`m${i}`, `c${i}@example.test`));
    }
    mailScope(db).upsertMessages(a.id, rows);
    expect(
      mailChangedFor(
        db,
        a.id,
        rows.map((r) => r.emailId),
      ),
    ).toEqual({ type: "mail.changed", contactIds: [], unknown: true });
  });
});

describe("GET /api/events", () => {
  it("answers 401 without a session", async () => {
    const { port } = await setup();
    expect((await open(port)).status).toBe(401);
  });

  it("answers 401 to an API token: the channel is for a UI session only", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("t", "write");
    const res = await app.inject({
      method: "GET",
      url: "/api/events",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(401);
  });

  it("streams an event after a feed upsert, with ids only", async () => {
    // Arrange
    const { port, a, contact, feed } = await setup();
    const pat = contact("Pat", PAT);
    const stream = await open(port, a.cookie);
    // Act
    await feed(a.id, [inbound("m1", PAT)]);
    await stream.waitFor("mail.changed");
    // Assert
    expect(stream.status).toBe(200);
    expect(eventsIn(stream.text())).toEqual([
      { type: "mail.changed", contactIds: [pat], unknown: false },
    ]);
    expect(stream.text()).not.toMatch(/SECRET|example\.test|nowhere/);
  });

  it("never sends user A's events to user B", async () => {
    // Arrange
    const { port, a, b, contact, feed } = await setup();
    const pat = contact("Pat", PAT);
    const sam = contact("Sam", SAM);
    const streamA = await open(port, a.cookie);
    const streamB = await open(port, b.cookie);
    // Act
    await feed(a.id, [inbound("m1", PAT)]);
    await streamA.waitFor("mail.changed");
    await feed(b.id, [inbound("m2", SAM)]);
    await streamB.waitFor("mail.changed");
    // Assert
    expect(eventsIn(streamB.text())).toEqual([
      { type: "mail.changed", contactIds: [sam], unknown: false },
    ]);
    expect(eventsIn(streamA.text())).toEqual([
      { type: "mail.changed", contactIds: [pat], unknown: false },
    ]);
  });

  it("closes the oldest stream when a user opens a fourth", async () => {
    const { port, a } = await setup();
    const first = await open(port, a.cookie);
    await open(port, a.cookie);
    await open(port, a.cookie);
    await open(port, a.cookie);
    await first.closed;
  });

  it("sends a heartbeat comment, 25 s by default", async () => {
    expect(HEARTBEAT_MS).toBe(25_000);
    const { port, a } = await setup(20);
    const stream = await open(port, a.cookie);
    await stream.waitFor(": ping");
  });

  it("closes the stream when the user is disabled", async () => {
    const { port, db, a } = await setup(20);
    const stream = await open(port, a.cookie);
    db.prepare("update users set disabled_at = 1 where id = ?").run(a.id);
    await stream.closed;
  });

  it("closes the stream when the session ends", async () => {
    const { port, app, a } = await setup(20);
    const stream = await open(port, a.cookie);
    app.sessions.destroy(a.token);
    await stream.closed;
  });

  it("does not hold app.close() back when a stream is open", async () => {
    const { port, a } = await setup();
    await open(port, a.cookie);
    await current!.app.close();
    // afterEach closes again: Fastify tolerates it.
  });
});
