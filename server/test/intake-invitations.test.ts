import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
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

const SERVER_ID = "mail.example.test";
const AUTH = "header:Authentication-Results:asText:all";
const GOOD = [`${SERVER_ID}; dkim=pass header.d=example.com`];
const START = Date.parse("2026-12-02T10:00:00Z");
const SAME_SITE = {
  origin: "http://localhost:80",
  "sec-fetch-site": "same-origin",
};

type Ics = Partial<{
  method: string;
  uid: string;
  sequence: number;
  summary: string;
  organizer: string;
  start: string;
  end: string;
}>;
const ics = (o: Ics = {}) =>
  [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `METHOD:${o.method ?? "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:${o.uid ?? "inv-1@example.com"}`,
    `SEQUENCE:${o.sequence ?? 0}`,
    `DTSTART:${o.start ?? "20261210T140000Z"}`,
    `DTEND:${o.end ?? "20261210T150000Z"}`,
    `SUMMARY:${o.summary ?? "Quarterly review"}`,
    "LOCATION:Salle Pasteur",
    `ORGANIZER;CN=Alice:mailto:${o.organizer ?? "alice@example.com"}`,
    "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:a@example.test",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

/** One origin in front of the mail and the calendar fakes, as Stalwart is one server. */
async function startProxy(mail: FakeMailServer, calendar: FakeCalendarServer) {
  const hosts: string[] = [];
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
        { method: req.method, headers: { ...req.headers, host: target.host } },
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
    hosts,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

type Current = {
  app: FastifyInstance;
  db: Db;
  mail: FakeMailServer;
  calendar: FakeCalendarServer;
  proxy: Awaited<ReturnType<typeof startProxy>>;
};
let current: Current | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await current?.app.close();
  current?.db.close();
  await current?.proxy.close();
  await current?.mail.close();
  await current?.calendar.close();
  current = undefined;
});

async function setup() {
  const fetched: string[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    fetched.push(
      new URL(input instanceof Request ? input.url : String(input)).host,
    );
    return real(input, init);
  });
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

  const addUser = (n: "a" | "b") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        ...SAME_SITE,
      },
    };
  };
  let n = 0;
  /** Delivers an invitation mail `seconds` after the start; returns its id. */
  const deliver = (
    user: "a" | "b",
    seconds: number,
    o: Ics & { from?: string; auth?: string[] | null; id?: string } = {},
  ) => {
    const id = o.id ?? `m${++n}`;
    const account = mail.account(`acc-${user}`);
    (account.blobs ??= {})[`${id}-blob`] = {
      type: "text/calendar",
      body: ics(o),
    };
    account.emails.push({
      id,
      mailboxIds: { [`${user}-inbox`]: true },
      keywords: {},
      from: [
        { name: null, email: o.from ?? o.organizer ?? "alice@example.com" },
      ],
      subject: id,
      receivedAt: new Date(START + seconds * 1000).toISOString(),
      textBody: [
        {
          partId: "1",
          blobId: `${id}-blob`,
          type: "text/calendar",
          name: "i.ics",
        },
      ],
      ...(o.auth === null ? {} : { [AUTH]: o.auth ?? GOOD }),
    });
    return id;
  };
  const at = (seconds: number) => {
    clock = START + seconds * 1000;
  };
  const tick = async () => {
    await app.intakeScheduler.tick();
  };
  const events = (user: "a" | "b") => calendar.events(`acc-${user}`);
  const log = (userId: number) =>
    db
      .prepare(
        "select message_id, action, reason, uid from intake_log where user_id = ? and kind = 'invitation' order by id",
      )
      .all(userId) as {
      message_id: string;
      action: string;
      reason: string | null;
      uid: string | null;
    }[];
  const audits = () =>
    db.prepare("select * from audit_log where entity = 'calendar_event'").all();
  return {
    app,
    db,
    mail,
    calendar,
    proxy,
    fetched,
    addUser,
    deliver,
    at,
    tick,
    events,
    log,
    audits,
  };
}

/** Sets the cursor (first pass), then delivers and scans. */
async function primed(t: Awaited<ReturnType<typeof setup>>) {
  const a = t.addUser("a");
  await t.tick();
  return a;
}

describe("invitation intake", () => {
  it("adds a verified REQUEST as a tentative event, tells nobody, and audits it once", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10);
    t.at(60);

    await t.tick();

    const [event] = t.events("a");
    expect(t.events("a")).toHaveLength(1);
    expect(event).toMatchObject({
      uid: "inv-1@example.com",
      title: "Quarterly review",
      status: "tentative",
      start: "2026-12-10T14:00:00",
      timeZone: "Etc/UTC",
      duration: "PT1H",
      sequence: 0,
    });
    expect(t.log(a.id)).toEqual([
      expect.objectContaining({ action: "inserted", uid: "inv-1@example.com" }),
    ]);
    expect(t.audits()).toHaveLength(1);
    // Nothing reaches the organizer: no mail, no scheduling message, no CalDAV.
    expect(t.mail.submissions).toEqual([]);
    expect(t.calendar.sentInvitations).toEqual([]);
    expect(t.calendar.davRequests()).toEqual([]);
    const sets = t.calendar.calls("CalendarEvent/set");
    expect(JSON.stringify(sets.map((r) => r.body))).not.toContain(
      "sendSchedulingMessages",
    );
  });

  it("opens no connection other than the internal Stalwart", async () => {
    const t = await setup();
    await primed(t);
    t.deliver("a", 10);
    t.at(60);

    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    const internal = new URL(t.proxy.origin).host;
    expect(t.fetched.length).toBeGreaterThan(0);
    expect(t.fetched.filter((h) => h !== internal)).toEqual([]);
  });

  it("never duplicates a uid, however often the message or its copies come", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10);
    t.at(60);
    await t.tick();
    t.deliver("a", 70); // the same invitation delivered again
    t.at(120);
    await t.tick();
    await t.tick();
    // A lost cursor re-reads the old mail: the log and the uid lookup stop a second copy.
    t.db.prepare("delete from intake_cursors").run();
    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    expect(t.log(a.id).map((r) => r.action)).toEqual(["inserted", "skipped"]);
    expect(t.audits()).toHaveLength(1);
  });

  it("updates the event for a higher SEQUENCE and ignores a lower one", async () => {
    const t = await setup();
    await primed(t);
    t.deliver("a", 10);
    t.at(60);
    await t.tick();
    t.deliver("a", 70, {
      sequence: 2,
      summary: "Quarterly review (moved)",
      start: "20261211T090000Z",
      end: "20261211T100000Z",
    });
    t.deliver("a", 80, { sequence: 1, summary: "stale" });
    t.at(120);

    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    expect(t.events("a")[0]).toMatchObject({
      title: "Quarterly review (moved)",
      start: "2026-12-11T09:00:00",
      sequence: 2,
      status: "tentative",
    });
  });

  it("cancels the event on CANCEL, and CANCEL of an unknown uid does nothing", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10);
    t.at(60);
    await t.tick();
    t.deliver("a", 70, { method: "CANCEL", sequence: 1 });
    t.deliver("a", 71, {
      method: "CANCEL",
      sequence: 1,
      uid: "other@example.com",
    });
    t.at(120);

    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    expect(t.events("a")[0]).toMatchObject({
      status: "cancelled",
      sequence: 1,
    });
    expect(t.log(a.id).map((r) => [r.action, r.reason])).toEqual([
      ["inserted", null],
      ["cancelled", null],
      ["skipped", "no_local_copy"],
    ]);
  });

  it("adds nothing for an unverified sender", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10, { from: "mallory@example.net" }); // not the organizer
    t.deliver("a", 11, { auth: null }); // no result exposed
    t.deliver("a", 12, {
      auth: ["evil.example; dmarc=pass header.from=example.com"],
    });
    t.deliver("a", 13, {
      auth: [`${SERVER_ID}; dkim=fail header.d=example.com`],
    });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.log(a.id).map((r) => r.reason)).toEqual([
      "unverified",
      "unverified",
      "unverified",
      "unverified",
    ]);
    expect(t.audits()).toEqual([]);
  });

  it("does not let a verified stranger overwrite or cancel an event that is not theirs", async () => {
    const t = await setup();
    const a = await primed(t);
    t.calendar.seed("acc-a", {
      "@type": "Event",
      uid: "inv-1@example.com",
      title: "My own meeting",
      start: "2026-12-10T08:00:00",
      timeZone: "Etc/UTC",
      duration: "PT1H",
      sequence: 0,
      calendarIds: { "acc-a-cal": true },
      participants: { me: { email: "a@example.test", roles: { owner: true } } },
    });
    const auth = [`${SERVER_ID}; dkim=pass header.d=example.net`];
    t.deliver("a", 10, { sequence: 3, organizer: "mallory@example.net", auth });
    t.deliver("a", 11, {
      method: "CANCEL",
      sequence: 4,
      organizer: "mallory@example.net",
      auth,
    });
    t.at(60);

    await t.tick();

    expect(t.events("a")[0]).toMatchObject({
      title: "My own meeting",
      sequence: 0,
    });
    expect(t.log(a.id).map((r) => r.reason)).toEqual([
      "organizer_mismatch",
      "organizer_mismatch",
    ]);
  });

  it("adds nothing with the switch off, and does not backfill when it is switched on again", async () => {
    const t = await setup();
    const a = await primed(t);
    const put = (on: boolean) =>
      t.app.inject({
        method: "PUT",
        url: "/api/intake/prefs",
        headers: a.headers,
        payload: { autoInvitations: on },
      });
    expect((await put(false)).json()).toEqual({
      autoInvitations: false,
      autoAppointments: true,
    });
    t.deliver("a", 10);
    t.at(60);

    await t.tick();
    expect(t.events("a")).toEqual([]);
    expect(t.log(a.id)).toEqual([]);

    await put(true);
    t.at(90);
    await t.tick(); // sets a fresh cursor
    expect(t.events("a")).toEqual([]);
    t.deliver("a", 100, { uid: "later@example.com" });
    t.at(120);
    await t.tick();
    expect(t.events("a").map((e) => e.uid)).toEqual(["later@example.com"]);
  });

  it("keeps each user's switch, events and log apart", async () => {
    const t = await setup();
    const a = t.addUser("a");
    const b = t.addUser("b");
    await t.tick();
    t.deliver("a", 10);
    t.at(60);

    expect(
      (
        await t.app.inject({
          method: "PUT",
          url: "/api/intake/prefs",
          headers: b.headers,
          payload: { autoInvitations: false },
        })
      ).json(),
    ).toEqual({ autoInvitations: false, autoAppointments: true });
    await t.tick();

    expect(
      (
        await t.app.inject({
          url: "/api/intake/prefs",
          headers: a.headers,
        })
      ).json(),
    ).toEqual({ autoInvitations: true, autoAppointments: true });
    expect(t.events("a")).toHaveLength(1);
    expect(t.events("b")).toEqual([]);
    expect(t.log(b.id)).toEqual([]);
    const bodies = t.calendar.requests
      .map((r) => JSON.stringify(r.body))
      .join("");
    expect(bodies).not.toContain("acc-b");
  });

  it("answers 401 without a session on the switch route", async () => {
    const t = await setup();
    const res = await t.app.inject({ url: "/api/intake/prefs" });
    expect(res.statusCode).toBe(401);
  });

  it("goes on with the other accounts when one fails", async () => {
    const t = await setup();
    const a = t.addUser("a");
    const b = t.addUser("b");
    await t.tick();
    t.deliver("a", 10);
    t.deliver("b", 10);
    t.mail.breakAccount("acc-a");
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.events("b")).toHaveLength(1);
    expect(t.log(b.id)).toHaveLength(1);

    t.mail.healAccount("acc-a");
    await t.tick();
    expect(t.events("a")).toHaveLength(1);
    expect(t.log(a.id).map((r) => r.action)).toEqual(["inserted"]);
  });

  it("loses nothing when Stalwart is unavailable: the message is handled once it is back", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10);
    t.at(60);
    t.calendar.fail(400);

    await t.tick();
    expect(t.events("a")).toEqual([]);
    expect(t.log(a.id)).toEqual([]);

    await t.tick();
    expect(t.events("a")).toHaveLength(1);
    expect(t.log(a.id).map((r) => r.action)).toEqual(["inserted"]);
  });

  it("gives up on a message that fails five passes in a row, and goes on to the next", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10, { uid: "bad@example.com" });
    t.deliver("a", 11, { uid: "good@example.com" });
    t.at(60);
    t.calendar.fail(...Array<number>(5).fill(400));

    for (let i = 0; i < 4; i++) await t.tick();
    expect(t.log(a.id)).toEqual([]);
    expect(t.events("a")).toEqual([]);

    await t.tick();
    expect(t.log(a.id).map((r) => [r.message_id, r.action])).toEqual([
      ["m1", "failed"],
      ["m2", "inserted"],
    ]);
    expect(t.events("a").map((e) => e.uid)).toEqual(["good@example.com"]);
  });

  it("ignores a mail that is not an invitation and replies to invitations", async () => {
    const t = await setup();
    const a = await primed(t);
    t.mail.account("acc-a").emails.push({
      id: "plain",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      from: [{ name: null, email: "zoe@client.test" }],
      subject: "Hello",
      receivedAt: new Date(START + 10_000).toISOString(),
    });
    t.deliver("a", 11, { method: "REPLY" });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.log(a.id)).toEqual([]);
  });
});
