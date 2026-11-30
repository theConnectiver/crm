import { expandEvent, type CalendarEvent } from "./recurrence";
import { instantAt, parseDayKey } from "./zonedTime";

const at = (day: string, zone = "UTC") => instantAt(parseDayKey(day), zone);
const base: CalendarEvent = {
  id: "e1",
  title: "Standup",
  start: "2026-11-02T09:00:00",
  duration: "PT30M",
  timeZone: "UTC",
  calendarIds: { cal: true },
};
const utcTimes = (events: ReturnType<typeof expandEvent>) =>
  events.map((o) => new Date(o.startMs).toISOString());

describe("recurring events", () => {
  it("returns a single event only when it touches the window", () => {
    const one = { ...base, start: "2026-12-10T10:00:00" };
    expect(
      expandEvent(one, at("2026-12-10"), at("2026-12-11"), "UTC"),
    ).toHaveLength(1);
    expect(
      expandEvent(one, at("2026-12-11"), at("2026-12-12"), "UTC"),
    ).toHaveLength(0);
  });

  it("repeats a weekly rule on each occurrence inside the window", () => {
    const weekly = {
      ...base,
      recurrenceRules: [{ frequency: "weekly", interval: 1 }],
    };
    const found = expandEvent(
      weekly,
      at("2026-12-01"),
      at("2027-01-01"),
      "UTC",
    );
    expect(utcTimes(found)).toEqual([
      "2026-12-07T09:00:00.000Z",
      "2026-12-14T09:00:00.000Z",
      "2026-12-21T09:00:00.000Z",
      "2026-12-28T09:00:00.000Z",
    ]);
  });

  it("honours byDay, interval and count", () => {
    const rule = {
      ...base,
      recurrenceRules: [
        {
          frequency: "weekly",
          interval: 2,
          byDay: [{ day: "mo" }, { day: "we" }],
          count: 3,
        },
      ],
    };
    const found = expandEvent(rule, at("2026-11-01"), at("2027-03-01"), "UTC");
    expect(utcTimes(found)).toEqual([
      "2026-11-02T09:00:00.000Z",
      "2026-11-04T09:00:00.000Z",
      "2026-11-16T09:00:00.000Z",
    ]);
  });

  it("stops at the until date and skips excluded occurrences", () => {
    const rule = {
      ...base,
      recurrenceRules: [{ frequency: "daily", until: "2026-11-05T09:00:00" }],
      recurrenceOverrides: { "2026-11-04T09:00:00": { excluded: true } },
    };
    const found = expandEvent(rule, at("2026-11-01"), at("2026-12-01"), "UTC");
    expect(utcTimes(found)).toEqual([
      "2026-11-02T09:00:00.000Z",
      "2026-11-03T09:00:00.000Z",
      "2026-11-05T09:00:00.000Z",
    ]);
  });

  it("repeats monthly on the same day and skips months that lack it", () => {
    const monthly = {
      ...base,
      start: "2026-01-31T09:00:00",
      recurrenceRules: [{ frequency: "monthly" }],
    };
    const found = expandEvent(
      monthly,
      at("2026-01-01"),
      at("2026-05-01"),
      "UTC",
    );
    expect(utcTimes(found)).toEqual([
      "2026-01-31T09:00:00.000Z",
      "2026-03-31T09:00:00.000Z",
    ]);
  });

  it("keeps the wall-clock hour across a daylight-saving change", () => {
    const newYork = {
      ...base,
      timeZone: "America/New_York",
      start: "2026-10-26T09:00:00",
      recurrenceRules: [{ frequency: "weekly" }],
    };
    const found = expandEvent(
      newYork,
      at("2026-10-25"),
      at("2026-11-10"),
      "UTC",
    );
    expect(utcTimes(found)).toEqual([
      "2026-10-26T13:00:00.000Z", // EDT, UTC-4
      "2026-11-02T14:00:00.000Z", // EST, UTC-5 after the change of 1 November
      "2026-11-09T14:00:00.000Z",
    ]);
  });

  it("reads a floating event in the viewer's time zone", () => {
    const floating = { ...base, timeZone: null, start: "2026-12-10T09:00:00" };
    const tokyo = expandEvent(
      floating,
      at("2026-12-09"),
      at("2026-12-12"),
      "Asia/Tokyo",
    );
    expect(utcTimes(tokyo)).toEqual(["2026-12-10T00:00:00.000Z"]);
  });
});
