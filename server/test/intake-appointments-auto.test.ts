import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { authorizeIntakeScanner } from "../src/auth/guard.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { detectMessage, pickAutoCandidate } from "../src/intake/autoInsert.ts";
import {
  detectFrenchAppointments,
  type AppointmentCandidate,
} from "../src/intake/frenchAppointments.ts";
import { stalwartAs } from "../src/stalwart/admin/index.ts";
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

/** One origin in front of the mail and the calendar fakes, as Stalwart is one server. */
async function startProxy(mail: FakeMailServer, calendar: FakeCalendarServer) {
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

type Deliver = Partial<{
  id: string;
  from: string;
  name: string | null;
  subject: string;
  text: string;
  auth: string[] | null;
  box: "inbox" | "sent";
}>;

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
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        ...SAME_SITE,
      },
    };
  };
  const addContact = (address: string): number => {
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name) values (?, 'Alice')",
        )
        .run(`s-${address}`).lastInsertRowid,
    );
    db.prepare(
      "insert into contact_addresses (contact_id, address_norm, is_primary, kind) values (?, ?, 1, 'Work')",
    ).run(id, address);
    return id;
  };
  let n = 0;
  /** Delivers a plain-text mail `seconds` after the start; returns its id. */
  const deliver = (user: "a" | "b", seconds: number, o: Deliver = {}) => {
    const id = o.id ?? `m${++n}`;
    mail.account(`acc-${user}`).emails.push({
      id,
      mailboxIds: { [`${user}-${o.box ?? "inbox"}`]: true },
      keywords: {},
      from: [{ name: o.name ?? null, email: o.from ?? "alice@example.com" }],
      subject: o.subject ?? "Point budget",
      receivedAt: new Date(START + seconds * 1000).toISOString(),
      htmlBody: [{ partId: "1", type: "text/plain" }],
      textBody: [{ partId: "1", type: "text/plain" }],
      bodyValues: { "1": { value: o.text ?? "RDV mardi 14h au bureau" } },
      attachments: [],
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
  const rows = (userId: number) =>
    db
      .prepare(
        "select id, message_id, kind, action, reason, event_id from intake_log where user_id = ? and kind = 'suggestion' order by id",
      )
      .all(userId) as {
      id: number;
      message_id: string;
      kind: string;
      action: string;
      reason: string | null;
      event_id: string | null;
    }[];
  const audits = () =>
    db.prepare("select * from audit_log where entity = 'calendar_event'").all();
  const put = (user: { headers: Record<string, string> }, payload: object) =>
    app.inject({
      method: "PUT",
      url: "/api/intake/prefs",
      headers: user.headers,
      payload,
    });
  const undo = (user: { headers: Record<string, string> }, id: number) =>
    app.inject({
      method: "POST",
      url: `/api/intake/${id}/undo`,
      headers: user.headers,
    });
  const emailQueries = (account: string) =>
    mail.requests.flatMap((r) => {
      const calls =
        (r.body as { methodCalls?: [string, Record<string, unknown>][] } | null)
          ?.methodCalls ?? [];
      return calls.filter(
        ([m, args]) => m === "Email/query" && args.accountId === account,
      );
    }).length;
  const bodyReads = (account: string) =>
    mail.requests.flatMap((r) => {
      const calls =
        (r.body as { methodCalls?: [string, Record<string, unknown>][] } | null)
          ?.methodCalls ?? [];
      return calls.filter(
        ([m, args]) =>
          m === "Email/get" &&
          args.accountId === account &&
          args.fetchTextBodyValues === true,
      );
    }).length;
  const deps = () => ({
    db,
    admin: () => stalwartAs(authorizeIntakeScanner()),
    authservId: SERVER_ID,
    now: () => clock,
  });
  return {
    app,
    db,
    mail,
    calendar,
    fetched,
    proxy,
    addUser,
    addContact,
    deliver,
    at,
    tick,
    events,
    rows,
    audits,
    put,
    undo,
    emailQueries,
    bodyReads,
    deps,
  };
}

/** Delivery needs the feed's first pass to have run (it sets the baseline). */
async function primed(
  t: Awaited<ReturnType<typeof setup>>,
  n: "a" | "b" = "a",
) {
  const user = t.addUser(n);
  await t.tick();
  return user;
}

describe("appointments detected on the feed: automatic insertion", () => {
  it("adds one tentative event for a verified known contact, titled from the subject, and tells nobody (A1)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    const id = t.deliver("a", 10, { subject: "Re: Point budget" });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    const [event] = t.events("a");
    expect(event).toMatchObject({
      title: "Point budget",
      status: "tentative",
      start: "2026-12-08T14:00:00",
      timeZone: "Europe/Paris",
      duration: "PT1H",
    });
    const guests = Object.values(
      event!.participants as Record<string, { email: string }>,
    ).map((p) => p.email);
    expect(guests.sort()).toEqual(["a@example.test", "alice@example.com"]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({
        message_id: id,
        action: "inserted",
        reason: "auto",
        event_id: event!.id,
      }),
    ]);
    expect(t.audits()).toHaveLength(1);
    expect(t.mail.submissions).toEqual([]);
    expect(t.calendar.sentInvitations).toEqual([]);
    expect(t.calendar.davRequests()).toEqual([]);
    const sets = t.calendar.calls("CalendarEvent/set");
    expect(JSON.stringify(sets.map((r) => r.body))).not.toContain(
      "sendSchedulingMessages",
    );
    const internal = new URL(t.proxy.origin).host;
    expect(t.fetched.filter((h) => h !== internal)).toEqual([]);
  });

  it("handles a message once, even when its row is lost: the uid lookup finds the event (A2)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    const id = t.deliver("a", 10);
    t.at(60);
    await t.tick();
    await t.tick();
    expect(t.events("a")).toHaveLength(1);

    t.db.prepare("delete from intake_log where user_id = ?").run(a.id);
    const user = { id: a.id, accountId: "acc-a", email: a.email };
    const again = await detectMessage(t.deps(), user, id);

    expect(again).toMatchObject({ action: "inserted" });
    expect(t.events("a")).toHaveLength(1);
    expect(t.rows(a.id)).toHaveLength(1);
    expect(await detectMessage(t.deps(), user, id)).toBeNull();
  });

  it("keeps an adopted event whose row was lost: no undo and no fingerprint, since it may carry the user's edits (A2)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    const id = t.deliver("a", 10);
    t.at(60);
    await t.tick();
    const [event] = t.events("a");
    t.db.prepare("delete from intake_log where user_id = ?").run(a.id);
    const user = { id: a.id, accountId: "acc-a", email: a.email };

    await detectMessage(t.deps(), user, id);

    expect(t.events("a")).toEqual([event]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({
        message_id: id,
        action: "inserted",
        reason: "kept",
        event_id: event!.id,
      }),
    ]);
    const stored = t.db
      .prepare("select snapshot from intake_log where user_id = ?")
      .get(a.id) as { snapshot: string | null };
    expect(stored.snapshot).toBeNull();
    const [row] = t.rows(a.id);
    expect((await t.undo(a, row!.id)).statusCode).toBe(404);
    expect(t.events("a")).toEqual([event]);
  });

  it("stores a suggestion, adds nothing, for an unknown sender (A3)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10, { from: "stranger@example.com" });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({
        action: "suggested",
        reason: "unknown_sender",
      }),
    ]);
  });

  it("stores a suggestion for a known contact whose sender is not verified, forged From included (A3)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    t.deliver("a", 10, { auth: null });
    t.deliver("a", 11, {
      auth: [`${SERVER_ID}; dkim=fail header.d=example.com`],
    });
    t.deliver("a", 12, {
      auth: [`${SERVER_ID}; dkim=pass header.d=evil.test`],
    });
    t.deliver("a", 13, { auth: ["other.host; dmarc=pass"] });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id).map((r) => [r.action, r.reason])).toEqual([
      ["suggested", "unverified"],
      ["suggested", "unverified"],
      ["suggested", "unverified"],
      ["suggested", "unverified"],
    ]);
  });

  it("stores a suggestion, adds nothing, when the sender's address belongs to two contacts (A3)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    const twin = Number(
      t.db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name) values ('s-twin', 'Twin')",
        )
        .run().lastInsertRowid,
    );
    t.db
      .prepare(
        "insert into contact_addresses (contact_id, address_norm, is_primary, kind) values (?, 'alice@example.com', 1, 'Work')",
      )
      .run(twin);
    t.deliver("a", 10);
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({
        action: "suggested",
        reason: "ambiguous_contact",
        event_id: null,
      }),
    ]);
    expect(t.audits()).toEqual([]);
  });

  it("records the start of the appointment on a suggestion, and no fingerprint", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10, { from: "stranger@example.com" });
    t.at(60);

    await t.tick();

    const stored = t.db
      .prepare("select start_at, snapshot from intake_log where user_id = ?")
      .get(a.id);
    expect(stored).toEqual({
      start_at: Date.parse("2026-12-08T14:00:00+01:00"),
      snapshot: null,
    });
  });

  it("records the start and a fingerprint of the event on an automatic insertion", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    t.deliver("a", 10);
    t.at(60);

    await t.tick();

    const stored = t.db
      .prepare("select start_at, snapshot from intake_log where user_id = ?")
      .get(a.id) as { start_at: number; snapshot: string };
    expect(stored.start_at).toBe(Date.parse("2026-12-08T14:00:00+01:00"));
    expect(stored.snapshot).toMatch(/^[0-9a-f]{64}$/);
  });

  it("records no start for a message with no appointment", async () => {
    const t = await setup();
    const a = await primed(t);
    t.deliver("a", 10, { text: "Bonjour, merci pour hier." });
    t.at(60);

    await t.tick();

    const stored = t.db
      .prepare("select action, start_at from intake_log where user_id = ?")
      .get(a.id);
    expect(stored).toEqual({ action: "skipped", start_at: null });
  });

  it("adds nothing for a date with no hour, and records the message as handled (A3)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    t.deliver("a", 10, { text: "Livraison prévue le 18 décembre" });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({ action: "skipped", reason: "no_candidate" }),
    ]);
  });

  it("ignores outgoing mail and a copy of the user's own mail (A7)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    t.deliver("a", 10, { box: "sent", from: "a@example.test" });
    const own = t.deliver("a", 11, { from: "a@example.test" });
    t.at(60);

    await t.tick();

    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({ message_id: own, reason: "own_mail" }),
    ]);
  });

  it("stops inserting with the switch off, still stores suggestions, and does not backfill (A6)", async () => {
    const t = await setup();
    const a = await primed(t);
    t.addContact("alice@example.com");
    expect(
      (
        await t.put(a, { autoInvitations: true, autoAppointments: false })
      ).json(),
    ).toEqual({
      autoInvitations: true,
      autoAppointments: false,
    });
    const first = t.deliver("a", 10);
    t.at(60);
    await t.tick();
    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({ message_id: first, reason: "switch_off" }),
    ]);

    await t.put(a, { autoInvitations: true, autoAppointments: true });
    const second = t.deliver("a", 70);
    t.at(120);
    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    expect(t.rows(a.id).map((r) => [r.message_id, r.action])).toEqual([
      [first, "suggested"],
      [second, "inserted"],
    ]);
  });

  it("keeps an omitted autoAppointments as it was on a PUT from an older client", async () => {
    const t = await setup();
    const a = t.addUser("a");
    await t.put(a, { autoInvitations: true, autoAppointments: false });

    const res = await t.put(a, { autoInvitations: false });

    expect(res.json()).toEqual({
      autoInvitations: false,
      autoAppointments: false,
    });
  });

  it("never brings back a suggestion the user dismissed (A4)", async () => {
    const t = await setup();
    const a = await primed(t);
    const id = t.deliver("a", 10, { from: "stranger@example.com" });
    t.at(60);
    await t.tick();
    const outcome = await t.app.inject({
      method: "POST",
      url: `/api/mail/accounts/acc-a/messages/${id}/appointments/outcome`,
      headers: a.headers,
      payload: { action: "dismissed" },
    });
    expect(outcome.statusCode).toBe(200);

    const user = { id: a.id, accountId: "acc-a", email: a.email };
    expect(await detectMessage(t.deps(), user, id)).toBeNull();

    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({ message_id: id, action: "dismissed" }),
    ]);
  });

  it("reads each mailbox with one Email/query per tick and each message body once (A9)", async () => {
    const t = await setup();
    await primed(t);
    t.addContact("alice@example.com");
    t.deliver("a", 10, { from: "stranger@example.com" });
    t.deliver("a", 11);
    t.at(60);
    const before = t.emailQueries("acc-a");

    await t.tick();
    await t.tick();

    expect(t.emailQueries("acc-a") - before).toBe(2);
    expect(t.bodyReads("acc-a")).toBe(2);
  });
});

describe("undo of an automatic insertion", () => {
  async function inserted() {
    const t = await setup();
    const a = await primed(t, "a");
    const b = t.addUser("b");
    t.addContact("alice@example.com");
    t.deliver("a", 10);
    t.at(60);
    await t.tick();
    const [row] = t.rows(a.id);
    return { t, a, b, row: row! };
  }

  it("removes the event and records it, and a second undo finds nothing (A5)", async () => {
    const { t, a, row } = await inserted();
    expect(t.events("a")).toHaveLength(1);

    const res = await t.undo(a, row.id);

    expect(res.statusCode).toBe(204);
    expect(t.events("a")).toEqual([]);
    expect(t.rows(a.id)).toEqual([
      expect.objectContaining({
        action: "dismissed",
        reason: "undone",
        event_id: null,
      }),
    ]);
    expect(t.audits()).toHaveLength(2);
    expect((await t.undo(a, row.id)).statusCode).toBe(404);
  });

  it("answers 404 to another user and leaves the event untouched (A5, A10)", async () => {
    const { t, b, row } = await inserted();

    const res = await t.undo(b, row.id);

    expect(res.statusCode).toBe(404);
    expect(t.events("a")).toHaveLength(1);
    const stored = t.db
      .prepare("select action from intake_log where id = ?")
      .get(row.id) as { action: string };
    expect(stored.action).toBe("inserted");
  });

  it("answers 401 without a session, 404 for an unknown id and 404 for a row that is not an automatic insertion", async () => {
    const { t, a } = await inserted();
    const anonymous = await t.app.inject({
      method: "POST",
      url: "/api/intake/1/undo",
    });
    expect(anonymous.statusCode).toBe(401);
    expect((await t.undo(a, 999_999)).statusCode).toBe(404);

    t.db
      .prepare(
        "insert into intake_log (user_id, kind, message_id, action, reason) values (?, 'suggestion', 'x', 'suggested', 'unknown_sender')",
      )
      .run(a.id);
    const suggested = t.rows(a.id).find((r) => r.message_id === "x")!;
    expect((await t.undo(a, suggested.id)).statusCode).toBe(404);
  });

  it("answers 409 and keeps the event when it is no longer tentative", async () => {
    const { t, a, row } = await inserted();
    const [event] = t.events("a");
    (event as Record<string, unknown>).status = "confirmed";

    const res = await t.undo(a, row.id);

    expect(res.statusCode).toBe(409);
    expect(t.events("a")).toHaveLength(1);
    expect(t.rows(a.id)[0]?.action).toBe("inserted");
  });

  it.each([
    ["title", "Renamed by the user"],
    ["start", "2026-12-09T10:00:00"],
    ["duration", "PT3H"],
    ["description", "Bring the contract"],
  ])(
    "answers 409, keeps the event and marks the row kept when the user changed its %s",
    async (field, value) => {
      const { t, a, row } = await inserted();
      const [event] = t.events("a");
      (event as Record<string, unknown>)[field] = value;

      const res = await t.undo(a, row.id);

      expect(res.statusCode).toBe(409);
      expect(t.events("a")).toHaveLength(1);
      expect(t.rows(a.id)[0]).toMatchObject({
        action: "inserted",
        reason: "kept",
      });
      expect((await t.undo(a, row.id)).statusCode).toBe(404);
    },
  );

  it("answers 409 and keeps the event when the user added a guest", async () => {
    const { t, a, row } = await inserted();
    const [event] = t.events("a");
    (event as Record<string, unknown>).participants = {
      ...(event!.participants as Record<string, unknown>),
      p3: {
        "@type": "Participant",
        email: "carol@example.com",
        roles: { attendee: true },
      },
    };

    const res = await t.undo(a, row.id);

    expect(res.statusCode).toBe(409);
    expect(t.events("a")).toHaveLength(1);
    expect(t.rows(a.id)[0]?.reason).toBe("kept");
  });

  it("checks only the status for a row added before the fingerprint existed", async () => {
    const { t, a, row } = await inserted();
    t.db
      .prepare("update intake_log set snapshot = null where id = ?")
      .run(row.id);
    const [event] = t.events("a");
    (event as Record<string, unknown>).title = "Renamed by the user";

    const res = await t.undo(a, row.id);

    expect(res.statusCode).toBe(204);
    expect(t.events("a")).toEqual([]);
  });
});

describe("isolation between users", () => {
  it("inserts only in the calendar of the user who received the mail and logs only for them (A10)", async () => {
    const t = await setup();
    const a = t.addUser("a");
    const b = t.addUser("b");
    await t.tick();
    t.addContact("alice@example.com");
    t.deliver("a", 10);
    t.at(60);

    await t.tick();

    expect(t.events("a")).toHaveLength(1);
    expect(t.events("b")).toEqual([]);
    expect(t.rows(b.id)).toEqual([]);
    expect(t.rows(a.id)).toHaveLength(1);
    const bodies = t.calendar.requests
      .map((r) => JSON.stringify(r.body))
      .join("");
    expect(bodies).not.toContain("acc-b");
  });
});

describe("automatic insertion rule (pure)", () => {
  const candidate = (text: string): AppointmentCandidate => ({
    start: "2026-12-08T14:00:00+01:00",
    allDay: false,
    title: "Rendez-vous",
    sourceSpan: { start: 0, end: text.length, text },
  });

  it("accepts one appointment with a weekday, a date or a relative day", () => {
    for (const text of [
      "RDV mardi 14h",
      "Le 12 décembre à 10h30",
      "Rendez-vous demain à 9h",
      "On se voit le 12/12 à 14h",
    ]) {
      expect(pickAutoCandidate([candidate(text)])).toEqual({
        candidate: candidate(text),
      });
    }
  });

  it("refuses a bare time, an approximation, a question and several appointments", () => {
    expect(pickAutoCandidate([candidate("Passez me voir à 16h")])).toEqual({
      reason: "no_explicit_date",
    });
    expect(pickAutoCandidate([candidate("mardi vers 14h")])).toEqual({
      reason: "hedged",
    });
    expect(pickAutoCandidate([candidate("mardi à 14h ?")])).toEqual({
      reason: "hedged",
    });
    expect(
      pickAutoCandidate([candidate("mardi 14h"), candidate("jeudi 10h")]),
    ).toEqual({ reason: "multiple_candidates" });
  });
});

describe("corpus negatives (A8)", () => {
  type Entry = { set: string; text: string; kind: string };
  const fixture = JSON.parse(
    readFileSync(
      new URL("./fixtures/fr-appointments.json", import.meta.url),
      "utf8",
    ),
  ) as { referenceDate: string; entries: Entry[] };
  const reference = new Date(fixture.referenceDate);

  it("selects no appointment for any of the 17 corpus negatives and 40 held-out negatives", () => {
    const negatives = fixture.entries.filter((e) => e.kind === "negative");
    expect(negatives).toHaveLength(57);
    const picked = negatives.filter((e) => {
      const found = detectFrenchAppointments(e.text, {
        referenceDate: reference,
      });
      return found.length > 0 && "candidate" in pickAutoCandidate(found);
    });
    expect(picked.map((e) => e.text)).toEqual([]);
  });
});
