import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import { SAME_SITE } from "./calendar-helpers.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";
import { testConfig } from "./helpers.ts";

// INT-2 (D-I5): answering an invitation of a mail adds the event and sends the
// REPLY through Stalwart. One Stalwart origin serves mail and calendar, as in
// production: a small router sends Calendar* methods to the calendar fake.

const KEY = "shared-stalwart-key-0123456789";
const HOST = "mail.example.test";
const AUTH = "header:Authentication-Results:asText:all";

const ics = (
  uid: string,
  attendee: string,
  method = "REQUEST",
  extra: { sequence?: number; summary?: string } = {},
) =>
  [
    "BEGIN:VCALENDAR",
    `METHOD:${method}`,
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SEQUENCE:${extra.sequence ?? 0}`,
    "DTSTART:20261210T140000Z",
    "DTEND:20261210T150000Z",
    `SUMMARY:${extra.summary ?? "Revue trimestrielle"}`,
    "LOCATION:Salle Pasteur",
    "ORGANIZER;CN=Alice:mailto:alice@example.com",
    `ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${attendee}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

type Ctx = {
  close: () => Promise<void>;
};
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

async function setup() {
  const mails = defaultMailAccounts();
  const message = (id: string, from: string, auth: string[]) => ({
    id,
    mailboxIds: { "a-inbox": true },
    keywords: {},
    subject: id,
    from: [{ name: null, email: from }],
    textBody: [
      {
        partId: "1",
        blobId: `${id}-blob`,
        name: "i.ics",
        type: "text/calendar",
      },
    ],
    [AUTH]: auth,
  });
  const good = [`${HOST}; dkim=pass header.d=example.com`];
  const a = mails["acc-a"]!;
  a.emails.push(
    message("inv", "alice@example.com", good),
    message("inv-spoof", "mallory@example.net", good),
    message("inv-other", "alice@example.com", good),
    message("inv-reply", "alice@example.com", good),
    message("inv-unauth", "alice@example.com", []),
    message("inv-forged", "mallory@example.net", good),
  );
  a.blobs = {
    ...a.blobs,
    "inv-blob": { type: "text/calendar", body: ics("u-1", "a@example.test") },
    "inv-spoof-blob": {
      type: "text/calendar",
      body: ics("u-2", "a@example.test"),
    },
    "inv-other-blob": {
      type: "text/calendar",
      body: ics("u-3", "someone@example.test"),
    },
    "inv-unauth-blob": {
      type: "text/calendar",
      body: ics("u-5", "a@example.test"),
    },
    "inv-forged-blob": {
      type: "text/calendar",
      body: ics("u-1", "a@example.test", "REQUEST", {
        sequence: 5,
        summary: "Forged",
      }),
    },
    "inv-reply-blob": {
      type: "text/calendar",
      body: ics("u-4", "a@example.test", "REPLY"),
    },
  };
  const mail: FakeMailServer = await startFakeMailServer({
    key: KEY,
    accounts: mails,
  });
  const calendar: FakeCalendarServer = await startFakeCalendarServer({
    key: KEY,
    accounts: ["acc-a", "acc-b", "acc-root"],
  });
  const router = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      let origin = mail.origin;
      if (req.method === "POST" && req.url === "/jmap") {
        const first = (
          JSON.parse(raw.toString("utf8")) as { methodCalls: [string][] }
        ).methodCalls[0]![0];
        if (first.startsWith("Calendar") || first.startsWith("x:")) {
          origin = calendar.origin;
        }
      }
      const target = new URL(req.url ?? "/", origin);
      const out = http.request(
        target,
        { method: req.method, headers: req.headers },
        (back) => {
          res.writeHead(back.statusCode ?? 502, back.headers);
          back.pipe(res);
        },
      );
      out.end(raw);
    });
  });
  await new Promise<void>((r) => router.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(router.address() as AddressInfo).port}`;
  const config = testConfig({
    STALWART_INTERNAL_URL: origin,
    STALWART_ADMIN_KEY: KEY,
    STALWART_URL: `https://${HOST}`,
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    rateLimits: { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  });
  const user = (n: string) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run(`acc-${n}`, email);
    return {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
      ...SAME_SITE,
    };
  };
  const a1 = user("a");
  const b1 = user("b");
  await app.ready();
  ctx = {
    close: async () => {
      await app.close();
      db.close();
      router.closeAllConnections();
      router.close();
      await mail.close();
      await calendar.close();
    },
  };
  const answer = (
    headers: Record<string, string>,
    id: string,
    status: string,
    account = "acc-a",
  ) =>
    app.inject({
      method: "POST",
      url: `/api/mail/accounts/${account}/messages/${id}/invitation/answer`,
      headers,
      payload: { status },
    });
  return { app, a: a1, b: b1, answer, calendar };
}

const eventsOf = (calendar: FakeCalendarServer, account: string) =>
  calendar.events(account);

describe("answering an invitation from a mail", () => {
  it("adds the event with the user's answer and sends the REPLY to the organizer", async () => {
    const { a, answer, calendar } = await setup();

    const res = await answer(a, "inv", "accepted");

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: true, status: "accepted" });
    const events = eventsOf(calendar, "acc-a");
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      uid: "u-1",
      title: "Revue trimestrielle",
      start: "2026-12-10T14:00:00",
      duration: "PT3600S",
    });
    expect(calendar.sentReplies).toEqual([
      {
        accountId: "acc-a",
        uid: "u-1",
        from: "a@example.test",
        to: "alice@example.com",
        status: "accepted",
      },
    ]);
  });

  it("changes the answer on a second tap without a second event", async () => {
    const { a, answer, calendar } = await setup();
    await answer(a, "inv", "accepted");

    const res = await answer(a, "inv", "declined");

    expect(res.json()).toMatchObject({
      created: false,
      previousStatus: "accepted",
      status: "declined",
    });
    expect(eventsOf(calendar, "acc-a")).toHaveLength(1);
    expect(calendar.sentReplies.map((r) => r.status)).toEqual([
      "accepted",
      "declined",
    ]);
  });

  it("stores a spoofed invitation locally but sends no REPLY", async () => {
    const { a, answer, calendar } = await setup();

    const res = await answer(a, "inv-spoof", "tentative");

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: true, replied: false });
    expect(eventsOf(calendar, "acc-a")).toHaveLength(1);
    expect(calendar.sentReplies).toEqual([]);
  });

  it("sends the REPLY when an unverified mail comes from the organizer", async () => {
    const { a, answer, calendar } = await setup();

    const res = await answer(a, "inv-unauth", "accepted");

    expect(res.json()).toMatchObject({ replied: true });
    expect(calendar.sentReplies).toMatchObject([
      { to: "alice@example.com", status: "accepted" },
    ]);
  });

  it("leaves the stored event unchanged on a forged higher-SEQUENCE update", async () => {
    const { a, answer, calendar } = await setup();
    await answer(a, "inv", "accepted");
    const before = structuredClone(eventsOf(calendar, "acc-a")[0]);

    const res = await answer(a, "inv-forged", "declined");

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: false, replied: false });
    const [after] = eventsOf(calendar, "acc-a");
    expect(after).toMatchObject({
      title: before!.title,
      start: before!.start,
      status: before!.status,
    });
    expect(calendar.sentReplies.map((r) => r.status)).toEqual(["accepted"]);
  });

  it("refuses an invitation of someone else, a REPLY and a bad answer", async () => {
    const { a, answer, calendar } = await setup();
    expect((await answer(a, "inv-other", "accepted")).statusCode).toBe(422);
    expect((await answer(a, "inv-reply", "accepted")).statusCode).toBe(422);
    expect((await answer(a, "inv", "maybe")).statusCode).toBe(400);
    expect((await answer(a, "nope", "accepted")).statusCode).toBe(404);
    expect(eventsOf(calendar, "acc-a")).toHaveLength(0);
    expect(calendar.sentReplies).toEqual([]);
  });

  it("tells the organizer 'declined' only when the tap created the event and sent a REPLY", async () => {
    const { a, answer, calendar } = await setup();
    // Created and replied: the client declines before deleting.
    await answer(a, "inv", "accepted");
    await answer(a, "inv", "declined");
    expect(calendar.sentReplies.map((r) => r.status)).toEqual([
      "accepted",
      "declined",
    ]);
    // Created without a REPLY: nothing to retract.
    const spoof = await answer(a, "inv-spoof", "accepted");
    expect(spoof.json()).toMatchObject({ created: true, replied: false });
    expect(calendar.sentReplies).toHaveLength(2);
    // Existing event: re-answering the previous status sends a REPLY only
    // under the trust rule.
    const back = await answer(a, "inv", "accepted");
    expect(back.json()).toMatchObject({ created: false, replied: true });
    expect(calendar.sentReplies.map((r) => r.status)).toEqual([
      "accepted",
      "declined",
      "accepted",
    ]);
  });

  it("never reaches another user's mailbox or calendar", async () => {
    const { b, answer, calendar } = await setup();
    expect((await answer(b, "inv", "accepted", "acc-a")).statusCode).toBe(403);
    // The message belongs to A: B's own mailbox has no such message.
    expect((await answer(b, "inv", "accepted", "acc-b")).statusCode).toBe(404);
    expect(eventsOf(calendar, "acc-a")).toHaveLength(0);
    expect(eventsOf(calendar, "acc-b")).toHaveLength(0);
    expect(calendar.sentReplies).toEqual([]);
  });

  it("makes the Agenda reply route send the REPLY too", async () => {
    const { a, app, calendar } = await setup();
    const id = calendar.seed("acc-a", {
      title: "Planning",
      start: "2026-12-03T09:00:00",
      duration: "PT1H",
      uid: "u-agenda",
      calendarIds: { "acc-a-cal": true },
      participants: {
        o: { email: "alice@example.com", roles: { owner: true } },
        p: {
          email: "a@example.test",
          roles: { attendee: true },
          participationStatus: "needs-action",
        },
      },
    });

    const res = await app.inject({
      method: "POST",
      url: `/api/calendar/accounts/acc-a/events/${id}/reply`,
      headers: a,
      payload: { status: "accepted" },
    });

    expect(res.statusCode).toBe(200);
    expect(calendar.sentReplies).toMatchObject([
      { to: "alice@example.com", status: "accepted" },
    ]);
  });
});
