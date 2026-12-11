import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
async function setup() {
  ctx = await makeCalendarApp();
  return ctx;
}

const base = (accountId: string) => `/api/calendar/accounts/${accountId}`;
const meeting = {
  calendarId: "acc-a-cal",
  title: "Kick-off",
  start: "2026-12-01T09:00:00",
  duration: "PT1H",
  timeZone: "Europe/Paris",
  description: "First meeting",
};

describe("calendar client: events of an account", () => {
  it("creates, reads, updates and deletes an event in the user's own calendar", async () => {
    const { app, a, server } = await setup();

    const created = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: meeting,
    });
    expect(created.statusCode).toBe(201);
    const event = created.json();
    expect(event).toMatchObject({
      title: "Kick-off",
      start: "2026-12-01T09:00:00",
      calendarIds: { "acc-a-cal": true },
    });

    const read = await app.inject({
      url: `${base("acc-a")}/events/${event.id}`,
      headers: a.headers,
    });
    expect(read.json()).toMatchObject({ id: event.id, title: "Kick-off" });

    const updated = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/events/${event.id}`,
      headers: a.headers,
      payload: { title: "Kick-off (moved)", description: null },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({ title: "Kick-off (moved)" });
    expect(updated.json()).not.toHaveProperty("description");

    const moved = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/events/${event.id}`,
      headers: a.headers,
      payload: { calendarId: "acc-a-work" },
    });
    expect(moved.json().calendarIds).toEqual({ "acc-a-work": true });

    const removed = await app.inject({
      method: "DELETE",
      url: `${base("acc-a")}/events/${event.id}`,
      headers: a.headers,
    });
    expect(removed.statusCode).toBe(204);
    expect(server.events("acc-a")).toEqual([]);
    const gone = await app.inject({
      url: `${base("acc-a")}/events/${event.id}`,
      headers: a.headers,
    });
    expect(gone.statusCode).toBe(404);
  });

  it("lists the calendars of the account", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: `${base("acc-a")}/calendars`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { name: string }) => c.name)).toEqual([
      "Personal",
      "Work",
    ]);
  });

  it("lists events by start time, within a range and per calendar, with paging", async () => {
    const { app, a, server } = await setup();
    const at = (start: string, calendar = "acc-a-cal", title = start) =>
      server.seed("acc-a", {
        title,
        start,
        duration: "PT1H",
        calendarIds: { [calendar]: true },
      });
    at("2026-12-03T10:00:00");
    at("2026-12-01T10:00:00");
    at("2026-12-02T10:00:00", "acc-a-work");
    const list = (query: string) =>
      app.inject({
        url: `${base("acc-a")}/events?${query}`,
        headers: a.headers,
      });

    const all = (await list("")).json();
    expect(all.total).toBe(3);
    expect(all.events.map((e: { start: string }) => e.start)).toEqual([
      "2026-12-01T10:00:00",
      "2026-12-02T10:00:00",
      "2026-12-03T10:00:00",
    ]);
    const range = (
      await list("from=2026-12-02T00:00:00Z&to=2026-12-03T00:00:00Z")
    ).json();
    expect(range.events.map((e: { start: string }) => e.start)).toEqual([
      "2026-12-02T10:00:00",
    ]);
    const work = (await list("calendarId=acc-a-work")).json();
    expect(work.total).toBe(1);
    const page = (await list("position=1&limit=1")).json();
    expect(page).toMatchObject({ total: 3, position: 1 });
    expect(page.events).toHaveLength(1);
    expect(page.events[0].start).toBe("2026-12-02T10:00:00");
  });

  it("stores the event only: no invitation is sent and participants are refused", async () => {
    const { app, a, server } = await setup();
    const withGuests = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: {
        ...meeting,
        participants: { p1: { sendTo: { imip: "mailto:x@example.test" } } },
      },
    });
    expect(withGuests.statusCode).toBe(400);
    expect(server.calls("CalendarEvent/set")).toHaveLength(0);

    const ok = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: meeting,
    });
    expect(ok.statusCode).toBe(201);
    const sent = JSON.stringify(server.calls("CalendarEvent/set"));
    expect(sent).not.toMatch(
      /participants|sendTo|replyTo|sendSchedulingMessages/,
    );
    expect(server.sentInvitations).toEqual([]);
  });

  it("refuses invalid input (400) and a calendar the account does not have (422)", async () => {
    const { app, a } = await setup();
    const post = (payload: object) =>
      app.inject({
        method: "POST",
        url: `${base("acc-a")}/events`,
        headers: a.headers,
        payload,
      });
    expect((await post({ ...meeting, start: "tomorrow" })).statusCode).toBe(
      400,
    );
    expect((await post({ calendarId: "acc-a-cal" })).statusCode).toBe(400);
    expect((await post({ ...meeting, calendarId: "nope" })).statusCode).toBe(
      422,
    );
    const empty = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/events/ev1`,
      headers: a.headers,
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
  });

  it("answers 404 for an event that does not exist, on read, update and delete", async () => {
    const { app, a } = await setup();
    const url = `${base("acc-a")}/events/ev999`;
    expect((await app.inject({ url, headers: a.headers })).statusCode).toBe(
      404,
    );
    expect(
      (
        await app.inject({
          method: "PATCH",
          url,
          headers: a.headers,
          payload: { title: "x" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "DELETE", url, headers: a.headers }))
        .statusCode,
    ).toBe(404);
  });
});

describe("calendar client: ownership on the server", () => {
  it("refuses (422) a calendar of another account, on create and on move, and stores nothing", async () => {
    const { app, a, server } = await setup();
    const created = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: meeting,
    });
    const id = created.json().id;
    const foreign = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-b-cal" },
    });
    expect(foreign.statusCode).toBe(422);
    const move = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/events/${id}`,
      headers: a.headers,
      payload: { calendarId: "acc-b-cal" },
    });
    expect(move.statusCode).toBe(422);
    expect(server.events("acc-a")).toHaveLength(1);
    expect(server.events("acc-a")[0]!.calendarIds).toEqual({
      "acc-a-cal": true,
    });
    expect(server.events("acc-b")).toEqual([]);
  });

  it("answers 404 for an event of another account, on read, update and delete", async () => {
    const { app, a, server } = await setup();
    const id = server.seed("acc-b", {
      title: "B's event",
      start: "2026-12-01T09:00:00",
      calendarIds: { "acc-b-cal": true },
    });
    const url = `${base("acc-a")}/events/${id}`;
    expect((await app.inject({ url, headers: a.headers })).statusCode).toBe(
      404,
    );
    const patch = await app.inject({
      method: "PATCH",
      url,
      headers: a.headers,
      payload: { title: "hijacked" },
    });
    expect(patch.statusCode).toBe(404);
    const del = await app.inject({
      method: "DELETE",
      url,
      headers: a.headers,
    });
    expect(del.statusCode).toBe(404);
    expect(server.events("acc-b")).toMatchObject([{ title: "B's event" }]);
  });
});

describe("calendar client: bounds", () => {
  it("refuses (400) too many or too large locations and recurrence rules", async () => {
    const { app, a } = await setup();
    const post = (extra: object) =>
      app.inject({
        method: "POST",
        url: `${base("acc-a")}/events`,
        headers: a.headers,
        payload: { ...meeting, ...extra },
      });
    const many = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`l${i}`, { name: "x" }]),
    );
    const fat = { l1: { name: "x".repeat(9000) } };
    const rules = Array.from({ length: 21 }, () => ({ frequency: "daily" }));
    const fatRules = [{ frequency: "daily", note: "x".repeat(9000) }];
    for (const extra of [
      { locations: many },
      { locations: fat },
      { recurrenceRules: rules },
      { recurrenceRules: fatRules },
    ]) {
      expect(
        (await post(extra)).statusCode,
        JSON.stringify(extra).slice(0, 40),
      ).toBe(400);
    }
    const ok = await post({
      locations: { l1: { name: "Room" } },
      recurrenceRules: [{ frequency: "daily" }],
    });
    expect(ok.statusCode).toBe(201);
  });

  it("refuses (400) a range whose from is after its to", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      url: `${base("acc-a")}/events?from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("calendar client: whose calendar", () => {
  it("lets the super-admin read and write the calendar of any account", async () => {
    const { app, root, server } = await setup();
    const created = await app.inject({
      method: "POST",
      url: `${base("acc-b")}/events`,
      headers: root.headers,
      payload: { ...meeting, calendarId: "acc-b-cal" },
    });
    expect(created.statusCode).toBe(201);
    expect(server.events("acc-b")).toHaveLength(1);
    const list = await app.inject({
      url: `${base("acc-b")}/events`,
      headers: root.headers,
    });
    expect(list.json().total).toBe(1);
  });

  it("answers 404 when the super-admin names an account Stalwart does not know", async () => {
    const { app, root } = await setup();
    const res = await app.inject({
      url: `${base("acc-ghost")}/calendars`,
      headers: root.headers,
    });
    expect(res.statusCode).toBe(404);
  });

  it("lists the accounts a user may open: their own, or all for the super-admin", async () => {
    const { app, a, root } = await setup();
    const own = await app.inject({
      url: "/api/calendar/accounts",
      headers: a.headers,
    });
    expect(own.json()).toEqual([{ accountId: "acc-a", email: a.email }]);
    const all = await app.inject({
      url: "/api/calendar/accounts",
      headers: root.headers,
    });
    // The caller's own account comes first, the others follow by e-mail.
    expect(all.json().map((x: { accountId: string }) => x.accountId)).toEqual([
      "acc-root",
      "acc-a",
      "acc-b",
    ]);
  });

  it("gives the super-admin a Stalwart account that is not a CRM user, and a plain user only their own", async () => {
    ctx = await makeCalendarApp({
      directory: [{ id: "acc-contact", email: "Contact@example.test" }],
    });
    const { app, a, root } = ctx;
    {
      const all = await app.inject({
        url: "/api/calendar/accounts",
        headers: root.headers,
      });
      expect(all.json()).toEqual([
        { accountId: "acc-root", email: root.email },
        { accountId: "acc-a", email: a.email },
        { accountId: "acc-b", email: "b@example.test" },
        { accountId: "acc-contact", email: "contact@example.test" },
      ]);
      const own = await app.inject({
        url: "/api/calendar/accounts",
        headers: a.headers,
      });
      expect(own.json()).toEqual([{ accountId: "acc-a", email: a.email }]);
    }
  });

  it("refuses a plain user the events of another account, a Stalwart-only one included", async () => {
    ctx = await makeCalendarApp({
      directory: [{ id: "acc-contact", email: "contact@example.test" }],
    });
    const { app, a } = ctx;
    {
      const denied = await app.inject({
        url: `${base("acc-contact")}/events`,
        headers: a.headers,
      });
      expect(denied.statusCode).toBe(403);
    }
  });

  it("puts the caller's own account first for the super-admin, whatever the e-mail order", async () => {
    const { app, b, a, db } = await setup();
    // Only one super-admin exists: move the role to `a`, whose e-mail sorts first.
    db.prepare("update users set role = 'user' where email = ?").run(
      "root@example.test",
    );
    db.prepare("update users set role = 'super-admin' where email = ?").run(
      b.email,
    );
    const res = await app.inject({
      url: "/api/calendar/accounts",
      headers: b.headers,
    });
    expect(res.json().map((x: { email: string }) => x.email)).toEqual([
      b.email,
      a.email,
      "root@example.test",
    ]);
  });
});

describe("calendar client: Stalwart failures", () => {
  it("stops after a 401 from Stalwart: one failed call, no retry, no key in the answer or the logs", async () => {
    const wrongKey = "adm-key-Wr0ng.value_Zz9+never-valid/Qq=";
    ctx = await makeCalendarApp({ adminKey: wrongKey });
    const { app, a, server, logs } = ctx;
    const get = () =>
      app.inject({ url: `${base("acc-a")}/calendars`, headers: a.headers });

    const first = await get();
    const second = await get();

    expect([first.statusCode, second.statusCode]).toEqual([503, 503]);
    expect(server.authFailures).toBe(1);
    const seen = [first.body, second.body, ...logs].join("\n");
    expect(seen).not.toContain(wrongKey);
    expect(seen).not.toContain(server.key);
  });

  it("answers 502 when Stalwart keeps failing, without leaking details", async () => {
    const { app, a, server } = await setup();
    server.fail(500, 500, 500, 500);
    const res = await app.inject({
      url: `${base("acc-a")}/calendars`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(502);
    expect(res.json().message).toMatch(/unavailable/);
  });
});

describe("calendar client: OpenAPI (O20)", () => {
  it("describes every calendar route", async () => {
    const { app, a } = await setup();
    const res = await app.inject({ url: "/openapi.json", headers: a.headers });
    // Appointments (CA4) have their own OpenAPI test in appointments.test.ts.
    const paths = Object.keys(res.json().paths).filter(
      (p) => p.startsWith("/api/calendar/") && !p.includes("/appointments"),
    );
    expect(paths.sort()).toEqual([
      "/api/calendar/accounts",
      "/api/calendar/accounts/{accountId}/booking-link",
      "/api/calendar/accounts/{accountId}/calendars",
      "/api/calendar/accounts/{accountId}/events",
      "/api/calendar/accounts/{accountId}/events/{eventId}",
      "/api/calendar/accounts/{accountId}/events/{eventId}/reply",
      "/api/calendar/accounts/{accountId}/free-busy",
      "/api/calendar/accounts/{accountId}/ics-feed",
    ]);
    const item =
      res.json().paths["/api/calendar/accounts/{accountId}/events/{eventId}"];
    expect(Object.keys(item).sort()).toEqual(["delete", "get", "patch"]);
  });
});

describe("calendar client: answering an invitation", () => {
  const invited = (email: string) => ({
    title: "Planning",
    start: "2026-12-03T09:00:00",
    duration: "PT1H",
    calendarIds: { "acc-b-cal": true },
    participants: {
      o: { email: "a@example.test", roles: { owner: true } },
      "p/1": {
        email,
        roles: { attendee: true },
        participationStatus: "needs-action",
      },
    },
  });

  it("stores the answer of the invited account in its own copy", async () => {
    const { app, b, server } = await setup();
    const id = server.seed("acc-b", invited("B@example.test"));

    const answered = await app.inject({
      method: "POST",
      url: `${base("acc-b")}/events/${id}/reply`,
      headers: b.headers,
      payload: { status: "tentative" },
    });

    expect(answered.statusCode).toBe(200);
    const participants = answered.json().participants;
    expect(participants["p/1"].participationStatus).toBe("tentative");
    expect(participants.o).not.toHaveProperty("participationStatus");
    const read = await app.inject({
      url: `${base("acc-b")}/events/${id}`,
      headers: b.headers,
    });
    expect(read.json().participants["p/1"].participationStatus).toBe(
      "tentative",
    );
  });

  it("answers for a Stalwart mailbox that has no CRM user row, looking its e-mail up in Stalwart", async () => {
    ctx = await makeCalendarApp({
      directory: [{ id: "acc-contact", email: "contact@example.test" }],
    });
    const { app, root, server } = ctx;
    const id = server.seed("acc-contact", {
      ...invited("Contact@example.test"),
      calendarIds: { "acc-contact-cal": true },
    });

    const answered = await app.inject({
      method: "POST",
      url: `${base("acc-contact")}/events/${id}/reply`,
      headers: root.headers,
      payload: { status: "accepted" },
    });

    expect(answered.statusCode).toBe(200);
    expect(answered.json().participants["p/1"].participationStatus).toBe(
      "accepted",
    );
  });

  it("refuses an account that is not invited, a bad answer and another user's account", async () => {
    const { app, a, b, server } = await setup();
    const id = server.seed("acc-b", invited("someone@example.test"));
    const reply = (headers: typeof a.headers, status: string, acc = "acc-b") =>
      app.inject({
        method: "POST",
        url: `${base(acc)}/events/${id}/reply`,
        headers,
        payload: { status },
      });

    expect((await reply(b.headers, "accepted")).statusCode).toBe(422);
    expect((await reply(b.headers, "maybe")).statusCode).toBe(400);
    expect((await reply(a.headers, "accepted")).statusCode).toBe(403);
    const missing = await app.inject({
      method: "POST",
      url: `${base("acc-b")}/events/nope/reply`,
      headers: b.headers,
      payload: { status: "accepted" },
    });
    expect(missing.statusCode).toBe(404);
  });
});
