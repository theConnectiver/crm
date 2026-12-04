import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";
import {
  FAKE_MAIL_KEY,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";

/** One origin in front of the mail and calendar fakes, as Stalwart is one host. */
function front(mail: FakeMailServer, cal: FakeCalendarServer) {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      let calendar = req.url === "/jmap/session";
      try {
        const m = JSON.parse(raw.toString()).methodCalls?.[0]?.[0];
        if (typeof m === "string" && /^Calendar/.test(m)) calendar = true;
      } catch {
        /* not JSON */
      }
      const target = new URL(calendar ? cal.origin : mail.origin);
      const up = http.request(
        {
          host: target.hostname,
          port: target.port,
          path: req.url,
          method: req.method,
          headers: req.headers,
        },
        (r) => {
          res.writeHead(r.statusCode ?? 500, r.headers);
          r.pipe(res);
        },
      );
      up.end(raw);
    });
  });
  return new Promise<{ origin: string; close: () => Promise<void> }>(
    (resolve) =>
      server.listen(0, "127.0.0.1", () =>
        resolve({
          origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          close: () => new Promise((r) => server.close(() => r())),
        }),
      ),
  );
}

let current:
  | {
      app: FastifyInstance;
      db: Db;
      mail: FakeMailServer;
      cal: FakeCalendarServer;
      proxy: { close: () => Promise<void> };
    }
  | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.proxy.close();
  await current?.mail.close();
  await current?.cal.close();
  current = undefined;
});

const day = 86_400_000;
const inDays = (n: number) =>
  new Date(Date.now() + n * day).toISOString().slice(0, 19);

async function setup() {
  const mail = await startFakeMailServer();
  const cal = await startFakeCalendarServer({
    key: FAKE_MAIL_KEY,
    accounts: ["acc-a", "acc-b"],
  });
  const proxy = await front(mail, cal);
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: proxy.origin, STALWART_ADMIN_KEY: FAKE_MAIL_KEY },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, mail, cal, proxy };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run(`acc-${n}`, email);
    return {
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const a = user("a");
  const b = user("b");
  await app.ready();

  // CRM: Zoe (two addresses) at Acme, with open and closed work.
  db.prepare("insert into companies (id, name) values (1, 'Acme')").run();
  db.prepare("insert into companies (id, name) values (2, 'Other')").run();
  db.prepare(
    `insert into contact_refs (id, stalwart_id, first_name, last_name, title, company_id, email_jsonb)
     values (1, 's1', 'Zoe', 'Martin', 'CEO', 1, ?)`,
  ).run(
    JSON.stringify([
      { email: "Zoe@Example.test", type: "Work" },
      { email: "zoe.home@example.test", type: "Home" },
    ]),
  );
  const deal = db.prepare(
    "insert into deals (name, company_id, contact_ids, stage, archived_at) values (?, ?, ?, ?, ?)",
  );
  deal.run("Open company deal", 1, "[]", "proposal", null);
  deal.run("Open contact deal", 2, "[1]", "lead", null);
  deal.run("Won deal", 1, "[1]", "won", null);
  deal.run("Lost deal", 1, "[1]", "lost", null);
  deal.run("Archived deal", 1, "[1]", "lead", "2026-01-01T00:00:00Z");
  deal.run("Unrelated deal", 2, "[]", "lead", null);
  const task = db.prepare(
    "insert into tasks (contact_id, text, done_date) values (1, ?, ?)",
  );
  task.run("Call back", null);
  task.run("Done task", "2026-11-01T00:00:00Z");

  // Mail of account A: 7 exchanges with Zoe, one with a look-alike, one draft.
  return { app, db, mail, cal, a, b };
}

const get = (
  app: FastifyInstance,
  headers: Record<string, string>,
  query: string,
): Promise<{ statusCode: number; json: () => Record<string, unknown> }> =>
  app.inject({ url: `/api/people?${query}`, headers }) as never;

function seedMail(mail: FakeMailServer) {
  const add = (e: Record<string, unknown>) =>
    mail.account("acc-a").emails.push(e as never);
  const zoe = { name: "Zoe", email: "zoe@example.test" };
  const me = { name: "A", email: "a@example.test" };
  for (let i = 1; i <= 7; i++) {
    add({
      id: `z${i}`,
      threadId: i === 7 ? "t-last" : `t${i}`,
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: `Subject ${i}`,
      receivedAt: `2026-11-0${i}T10:00:00Z`,
      preview: "SECRET BODY PREVIEW",
      from: i % 2 ? [zoe] : [me],
      to: i % 2 ? [me] : [zoe],
      cc: [],
    });
  }
  add({
    id: "look",
    mailboxIds: { "a-inbox": true },
    keywords: {},
    subject: "Look-alike",
    receivedAt: "2026-11-20T10:00:00Z",
    from: [{ name: "X", email: "xzoe@example.test.evil" }],
    to: [me],
  });
  add({
    id: "draft",
    mailboxIds: { "a-inbox": true },
    keywords: { $draft: true },
    subject: "Draft to Zoe",
    receivedAt: "2026-11-21T10:00:00Z",
    from: [me],
    to: [zoe],
  });
  add({
    id: "z8",
    threadId: "t-last",
    mailboxIds: { "a-inbox": true },
    keywords: {},
    subject: "Re: Subject 7",
    receivedAt: "2026-11-08T10:00:00Z",
    from: [me],
    to: [zoe, { name: "Pat", email: "pat@example.test" }],
    cc: [{ name: "Lee", email: "lee@example.test" }],
  });
}

describe("GET /api/people", () => {
  it("gives the contact, company, only open work, 5 newest exchanges, thread recipients and next appointment", async () => {
    const { app, mail, cal, a } = await setup();
    seedMail(mail);
    const guest = (email: string) => ({
      p1: { email, roles: { attendee: true } },
    });
    cal.seed("acc-a", {
      title: "Later meeting",
      start: inDays(20),
      duration: "PT1H",
      calendarIds: { "acc-a-cal": true },
      participants: guest("zoe.home@example.test"),
    });
    cal.seed("acc-a", {
      title: "Next meeting",
      start: inDays(5),
      duration: "PT1H",
      timeZone: "Europe/Paris",
      calendarIds: { "acc-a-cal": true },
      description: "SECRET AGENDA",
      participants: guest("ZOE@example.test"),
    });
    cal.seed("acc-a", {
      title: "Someone else",
      start: inDays(1),
      duration: "PT1H",
      calendarIds: { "acc-a-cal": true },
      participants: guest("other@example.test"),
    });
    cal.seed("acc-a", {
      title: "Cancelled",
      start: inDays(2),
      duration: "PT1H",
      status: "cancelled",
      calendarIds: { "acc-a-cal": true },
      participants: guest("zoe@example.test"),
    });

    const res = await get(
      app,
      a.headers,
      "address=zoe%40EXAMPLE.test&messageId=z7",
    );
    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, any>;
    expect(body.contact).toMatchObject({
      firstName: "Zoe",
      lastName: "Martin",
    });
    expect(body.company).toEqual({ id: 1, name: "Acme" });
    expect(body.deals.map((d: { name: string }) => d.name).sort()).toEqual([
      "Open company deal",
      "Open contact deal",
    ]);
    expect(body.tasks.map((t: { text: string }) => t.text)).toEqual([
      "Call back",
    ]);
    expect(
      body.exchanges.map((e: { messageId: string }) => e.messageId),
    ).toEqual(["z8", "z7", "z6", "z5", "z4"]);
    expect(body.exchanges[0]).toEqual({
      messageId: "z8",
      subject: "Re: Subject 7",
      date: "2026-11-08T10:00:00Z",
      direction: "sent",
    });
    expect(body.exchanges[1].direction).toBe("received");
    expect(
      body.threadRecipients.map((r: { email: string }) => r.email).sort(),
    ).toEqual([
      "a@example.test",
      "lee@example.test",
      "pat@example.test",
      "zoe@example.test",
    ]);
    expect(body.nextAppointment).toMatchObject({
      title: "Next meeting",
      timeZone: "Europe/Paris",
    });
    expect(JSON.stringify(body)).not.toMatch(/SECRET/);
    expect(Object.keys(body.exchanges[0]).sort()).toEqual([
      "date",
      "direction",
      "messageId",
      "subject",
    ]);
  });

  it("answers an empty object for an unknown address", async () => {
    const { app, mail, a } = await setup();
    seedMail(mail);
    const res = await get(app, a.headers, "address=nobody%40example.test");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({});
  });

  it("never shows user A's exchanges, appointments or thread to user B", async () => {
    const { app, mail, cal, b } = await setup();
    seedMail(mail);
    cal.seed("acc-a", {
      title: "A only",
      start: inDays(3),
      duration: "PT1H",
      calendarIds: { "acc-a-cal": true },
      participants: { p1: { email: "zoe@example.test" } },
    });
    const res = await get(
      app,
      b.headers,
      "address=zoe%40example.test&messageId=z8",
    );
    expect(res.statusCode).toBe(200);
    const body = res.json() as Record<string, unknown>;
    expect(body.exchanges).toEqual([]);
    expect(body.threadRecipients).toEqual([]);
    expect(body.nextAppointment).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/Subject|A only|pat@/);
  });

  it("refuses an invalid address and a request without a session", async () => {
    const { app, a } = await setup();
    for (const q of [
      "",
      "address=not-an-address",
      `address=${"a".repeat(260)}%40x.test`,
    ]) {
      expect((await get(app, a.headers, q)).statusCode).toBe(400);
    }
    expect(
      (await get(app, a.headers, "address=zoe%40example.test&messageId=a%2Fb"))
        .statusCode,
    ).toBe(400);
    expect((await get(app, {}, "address=zoe%40example.test")).statusCode).toBe(
      401,
    );
  });
});
