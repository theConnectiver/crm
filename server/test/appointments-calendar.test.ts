import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
async function setup(options: Parameters<typeof makeCalendarApp>[0] = {}) {
  ctx = await makeCalendarApp(options);
  return ctx;
}

const base = (accountId: string) => `/api/calendar/accounts/${accountId}`;
const url = `${base("acc-a")}/appointments`;
const meeting = {
  title: "Kick-off",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  participants: [],
};
const allDay = {
  title: "Holiday",
  allDay: true,
  start: "2026-12-24",
  end: "2026-12-25",
  participants: [],
};
const unfold = (text: string | undefined) => (text ?? "").replace(/\r\n /g, "");
const links = (db: NonNullable<typeof ctx>["db"]) =>
  db.prepare("select * from appointments").all() as Record<string, unknown>[];

describe("appointments: all-day events", () => {
  it("stores an all-day event as VALUE=DATE and returns it as dates in the view, the read and the list", async () => {
    const { app, a, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: allDay,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      allDay: true,
      start: "2026-12-24",
      end: "2026-12-25",
      timeZone: null,
      calendarId: null,
    });
    const ics = unfold(server.davEvent("acc-a", res.json().uid));
    expect(ics).toContain("DTSTART;VALUE=DATE:20261224");
    expect(ics).toContain("DTEND;VALUE=DATE:20261225");
    const read = await app.inject({
      url: `${url}/${res.json().uid}`,
      headers: a.headers,
    });
    const list = await app.inject({ url, headers: a.headers });
    expect(read.json()).toMatchObject({ allDay: true, start: "2026-12-24" });
    expect(list.json()).toEqual([
      expect.objectContaining({ allDay: true, end: "2026-12-25" }),
    ]);
  });

  it("switches an event between all-day and timed only when both dates come with it", async () => {
    const { app, a, server } = await setup();
    const made = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, timeZone: "Europe/Paris" },
    });
    const uid = made.json().uid as string;
    const patch = (payload: object) =>
      app.inject({
        method: "PATCH",
        url: `${url}/${uid}`,
        headers: a.headers,
        payload,
      });

    const bare = await patch({ allDay: true });
    const toDate = await patch({
      allDay: true,
      start: "2026-12-03",
      end: "2026-12-04",
    });
    const timedDateOnAllDay = await patch({ start: "2026-12-05T09:00:00Z" });
    const back = await patch({
      allDay: false,
      start: "2026-12-03T09:00:00Z",
      end: "2026-12-03T10:00:00Z",
    });

    expect(bare.statusCode).toBe(422);
    expect(toDate.statusCode).toBe(200);
    expect(toDate.json()).toMatchObject({ allDay: true, timeZone: null });
    expect(timedDateOnAllDay.statusCode).toBe(422);
    expect(back.statusCode).toBe(200);
    expect(back.json()).toMatchObject({ allDay: false, timeZone: null });
    expect(unfold(server.davEvent("acc-a", uid))).toContain(
      "DTSTART:20261203T090000Z",
    );
  });
});

describe("appointments: time zone", () => {
  it("writes the wall time of the zone and returns the zone with UTC instants", async () => {
    const { app, a, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, timeZone: "Europe/Paris" },
    });

    expect(res.json()).toMatchObject({
      allDay: false,
      timeZone: "Europe/Paris",
      start: "2026-12-01T09:00:00Z",
    });
    expect(unfold(server.davEvent("acc-a", res.json().uid))).toContain(
      "DTSTART;TZID=Europe/Paris:20261201T100000",
    );
    const read = await app.inject({
      url: `${url}/${res.json().uid}`,
      headers: a.headers,
    });
    expect(read.json()).toMatchObject({
      timeZone: "Europe/Paris",
      start: "2026-12-01T09:00:00Z",
      end: "2026-12-01T10:00:00Z",
    });
  });

  it("changes or clears the zone of an event without moving it in time", async () => {
    const { app, a, server } = await setup();
    const made = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, timeZone: "Europe/Paris" },
    });
    const uid = made.json().uid as string;

    const ny = await app.inject({
      method: "PATCH",
      url: `${url}/${uid}`,
      headers: a.headers,
      payload: { timeZone: "America/New_York" },
    });
    const none = await app.inject({
      method: "PATCH",
      url: `${url}/${uid}`,
      headers: a.headers,
      payload: { timeZone: null },
    });

    expect(ny.json()).toMatchObject({
      timeZone: "America/New_York",
      start: "2026-12-01T09:00:00Z",
    });
    expect(none.json()).toMatchObject({ timeZone: null });
    const ics = unfold(server.davEvent("acc-a", uid));
    expect(ics).toContain("DTSTART:20261201T090000Z");
    expect(ics).not.toContain("TZID");
  });
});

describe("appointments: validation", () => {
  const bad: [string, object][] = [
    [
      "timestamps on an all-day event",
      {
        allDay: true,
        start: "2026-12-24T09:00:00Z",
        end: "2026-12-25T09:00:00Z",
      },
    ],
    ["dates on a timed event", { start: "2026-12-24", end: "2026-12-25" }],
    ["a zone on an all-day event", { ...allDay, timeZone: "Europe/Paris" }],
    ["an unknown zone", { timeZone: "Mars/Olympus" }],
    ["a zone with parameter injection", { timeZone: "Europe/Paris;X=1" }],
    ["a calendar id that climbs", { calendarId: "../x" }],
    ["an all-day end equal to its start", { ...allDay, end: "2026-12-24" }],
    [
      "an impossible date",
      { ...allDay, start: "2026-02-30", end: "2026-03-01" },
    ],
  ];

  it.each(bad)("refuses %s and writes nothing", async (_name, extra) => {
    const { app, a, db, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, ...extra },
    });

    expect(res.statusCode).toBe(400);
    expect(links(db)).toEqual([]);
    expect(server.davRequests()).toEqual([]);
  });

  it("still accepts the old payload and writes plain UTC with no calendar chosen", async () => {
    const { app, a, db, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      allDay: false,
      timeZone: null,
      calendarId: null,
    });
    expect(unfold(server.davEvent("acc-a", res.json().uid))).toContain(
      "DTSTART:20261201T090000Z",
    );
    expect(links(db)[0]).toMatchObject({ calendar_id: null });
  });
});

describe("appointments: calendar choice", () => {
  it("writes the event in the chosen calendar's collection and remembers the choice", async () => {
    const { app, a, db, server } = await setup();

    const work = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-a-work" },
    });
    const personal = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-a-cal" },
    });

    expect(work.statusCode).toBe(201);
    expect(work.json().calendarId).toBe("acc-a-work");
    expect(server.davEvent("acc-a", work.json().uid, "work")).toContain(
      "SUMMARY:Kick-off",
    );
    expect(server.davEvent("acc-a", work.json().uid)).toBeUndefined();
    expect(server.davEvent("acc-a", personal.json().uid)).toContain(
      "SUMMARY:Kick-off",
    );
    const read = await app.inject({
      url: `${url}/${work.json().uid}`,
      headers: a.headers,
    });
    expect(read.json()).toMatchObject({ calendarId: "acc-a-work" });
    expect(links(db).map((l) => l.calendar_id)).toEqual([
      "acc-a-work",
      "acc-a-cal",
    ]);
  });

  it("finds the collection by display name when its path segment is not the calendar id", async () => {
    const { app, a, server } = await setup({ workSegment: () => "work" });

    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-a-work" },
    });

    expect(res.statusCode).toBe(201);
    expect(server.davEvent("acc-a", res.json().uid, "work")).toContain(
      "SUMMARY:Kick-off",
    );
  });

  it("refuses another user's calendar and an unknown one, with no write and no link", async () => {
    const { app, a, db, server } = await setup();

    const foreign = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-b-work" },
    });
    const unknown = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "nope" },
    });

    expect([foreign.statusCode, unknown.statusCode]).toEqual([422, 422]);
    expect(foreign.json().message).toContain("does not belong");
    expect(links(db)).toEqual([]);
    expect(server.davRequests()).toEqual([]);
    expect(server.davEvent("acc-b", "x", "work")).toBeUndefined();
  });

  it("accepts the same calendar on update and refuses a move or another user's calendar", async () => {
    const { app, a, server } = await setup();
    const made = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, calendarId: "acc-a-work" },
    });
    const uid = made.json().uid as string;
    const patch = (calendarId: string) =>
      app.inject({
        method: "PATCH",
        url: `${url}/${uid}`,
        headers: a.headers,
        payload: { calendarId, title: "Renamed" },
      });

    const same = await patch("acc-a-work");
    const move = await patch("acc-a-cal");
    const foreign = await patch("acc-b-work");

    expect(same.statusCode).toBe(200);
    expect(same.json()).toMatchObject({
      title: "Renamed",
      calendarId: "acc-a-work",
    });
    expect([move.statusCode, foreign.statusCode]).toEqual([422, 422]);
    expect(move.json().message).toContain("cannot be moved");
    expect(foreign.json().message).toContain("does not belong");
    expect(server.davEvent("acc-a", uid, "work")).toContain("SUMMARY:Renamed");
  });
});

describe("calendar event list: JSCalendar fields pass through", () => {
  it("returns showWithoutTime, timeZone and calendarIds of an event, for the UI all-day row", async () => {
    const { app, a } = await setup();
    await app.inject({
      method: "POST",
      url: `${base("acc-a")}/events`,
      headers: a.headers,
      payload: {
        calendarId: "acc-a-work",
        title: "Holiday",
        start: "2026-12-24T00:00:00",
        duration: "P1D",
        timeZone: "Europe/Paris",
        showWithoutTime: true,
      },
    });

    const list = await app.inject({
      url: `${base("acc-a")}/events`,
      headers: a.headers,
    });

    expect(list.json().events).toEqual([
      expect.objectContaining({
        showWithoutTime: true,
        timeZone: "Europe/Paris",
        calendarIds: { "acc-a-work": true },
      }),
    ]);
  });
});
