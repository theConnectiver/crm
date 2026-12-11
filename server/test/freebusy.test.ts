import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const WEEK = "from=2026-12-07T00:00:00Z&to=2026-12-14T00:00:00Z";
const url = (acc: string, q = WEEK) =>
  `/api/calendar/accounts/${acc}/free-busy?${q}`;
const ev = (over: Record<string, unknown>) => ({
  "@type": "Event",
  calendarIds: { "acc-a-cal": true },
  title: "x",
  timeZone: "Europe/Paris",
  duration: "PT1H",
  ...over,
});

describe("free/busy", () => {
  it("merges overlaps, handles all-day and recurring events in Europe/Paris, ignores foreign calendars", async () => {
    ctx = await makeCalendarApp();
    const { app, a, server } = ctx;
    server.addCalendar("acc-a", {
      id: "shared",
      name: "Shared",
      isSubscribed: false,
    });
    // Mon 7 Dec 09:00-10:00 Paris = 08:00Z; overlaps the next one.
    server.seed("acc-a", ev({ start: "2026-12-07T09:00:00" }));
    server.seed(
      "acc-a",
      ev({ start: "2026-12-07T09:30:00", duration: "PT2H" }),
    );
    // Free and cancelled events do not count.
    server.seed(
      "acc-a",
      ev({ start: "2026-12-07T15:00:00", freeBusyStatus: "free" }),
    );
    server.seed(
      "acc-a",
      ev({ start: "2026-12-07T16:00:00", status: "cancelled" }),
    );
    // All-day Wed 9 Dec: whole day in Paris (UTC+1).
    server.seed(
      "acc-a",
      ev({
        start: "2026-12-09T00:00:00",
        duration: "P1D",
        showWithoutTime: true,
        timeZone: null,
      }),
    );
    // Daily 14:00 from the previous week, 3 times, second one moved away by an exclusion.
    server.seed(
      "acc-a",
      ev({
        start: "2026-12-04T14:00:00",
        recurrenceRules: [{ frequency: "daily", count: 5 }],
        recurrenceOverrides: { "2026-12-08T14:00:00": { excluded: true } },
      }),
    );
    // Foreign calendar: never read.
    server.seed(
      "acc-a",
      ev({ start: "2026-12-10T09:00:00", calendarIds: { shared: true } }),
    );
    // Another user's event: never read.
    server.seed(
      "acc-b",
      ev({ start: "2026-12-10T11:00:00", calendarIds: { "acc-b-cal": true } }),
    );

    const res = await app.inject({ url: url("acc-a"), headers: a.headers });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ timeZone: "Europe/Paris" });
    expect(res.json().busy).toEqual([
      { start: "2026-12-07T08:00:00.000Z", end: "2026-12-07T10:30:00.000Z" },
      { start: "2026-12-07T13:00:00.000Z", end: "2026-12-07T14:00:00.000Z" },
      { start: "2026-12-08T23:00:00.000Z", end: "2026-12-09T23:00:00.000Z" },
    ]);
  });

  it("refuses another user's account and a bad window", async () => {
    ctx = await makeCalendarApp();
    const { app, a } = ctx;
    const other = await app.inject({ url: url("acc-b"), headers: a.headers });
    expect(other.statusCode).toBe(403);
    const bad = await app.inject({
      url: url("acc-a", "from=2026-12-14T00:00:00Z&to=2026-12-07T00:00:00Z"),
      headers: a.headers,
    });
    expect(bad.statusCode).toBe(400);
  });
});
