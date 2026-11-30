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

  describe("monthly and yearly rules with n-th days", () => {
    const wide = (event: CalendarEvent, to = "2027-03-01") =>
      utcTimes(expandEvent(event, at("2026-11-01"), at(to), "UTC"));

    it("shows the 2nd Tuesday of each month", () => {
      const event = {
        ...base,
        start: "2026-11-10T09:00:00",
        recurrenceRules: [
          { frequency: "monthly", byDay: [{ day: "tu", nthOfPeriod: 2 }] },
        ],
      };
      expect(wide(event)).toEqual([
        "2026-11-10T09:00:00.000Z",
        "2026-12-08T09:00:00.000Z",
        "2027-01-12T09:00:00.000Z",
        "2027-02-09T09:00:00.000Z",
      ]);
    });

    it("shows the last Friday of each month", () => {
      const event = {
        ...base,
        start: "2026-11-27T09:00:00",
        recurrenceRules: [
          { frequency: "monthly", byDay: [{ day: "fr", nthOfPeriod: -1 }] },
        ],
      };
      expect(wide(event)).toEqual([
        "2026-11-27T09:00:00.000Z",
        "2026-12-25T09:00:00.000Z",
        "2027-01-29T09:00:00.000Z",
        "2027-02-26T09:00:00.000Z",
      ]);
    });

    it("shows the last working day with bySetPosition -1", () => {
      const event = {
        ...base,
        start: "2026-11-30T09:00:00",
        recurrenceRules: [
          {
            frequency: "monthly",
            byDay: ["mo", "tu", "we", "th", "fr"].map((day) => ({ day })),
            bySetPosition: [-1],
          },
        ],
      };
      expect(wide(event)).toEqual([
        "2026-11-30T09:00:00.000Z",
        "2026-12-31T09:00:00.000Z",
        "2027-01-29T09:00:00.000Z",
        "2027-02-26T09:00:00.000Z",
      ]);
    });

    it("counts a negative month day from the end of the month", () => {
      const event = {
        ...base,
        start: "2026-11-30T09:00:00",
        recurrenceRules: [{ frequency: "monthly", byMonthDay: [-1] }],
      };
      expect(wide(event, "2027-03-01").slice(-2)).toEqual([
        "2027-01-31T09:00:00.000Z",
        "2027-02-28T09:00:00.000Z",
      ]);
    });

    it("counts a yearly n-th weekday over the whole year", () => {
      const event = {
        ...base,
        start: "2026-01-13T09:00:00",
        recurrenceRules: [
          { frequency: "yearly", byDay: [{ day: "tu", nthOfPeriod: 2 }] },
        ],
      };
      expect(wide(event, "2028-01-01")).toEqual(["2027-01-12T09:00:00.000Z"]);
    });

    it("shows the start alone when a rule part is not handled", () => {
      const rules = [
        { frequency: "yearly", byMonth: ["3"] },
        { frequency: "monthly", byHour: [10] },
        { frequency: "hourly" },
      ];
      for (const rule of rules) {
        const event = {
          ...base,
          start: "2026-11-10T09:00:00",
          recurrenceRules: [rule],
        };
        expect(wide(event, "2028-01-01")).toEqual(["2026-11-10T09:00:00.000Z"]);
      }
    });
  });

  describe("long series", () => {
    it("shows a daily series started 20 years ago", () => {
      const event = {
        ...base,
        start: "2006-12-01T09:00:00",
        recurrenceRules: [{ frequency: "daily" }],
      };
      const found = expandEvent(
        event,
        at("2026-12-01"),
        at("2026-12-04"),
        "UTC",
      );
      expect(utcTimes(found)).toEqual([
        "2026-12-01T09:00:00.000Z",
        "2026-12-02T09:00:00.000Z",
        "2026-12-03T09:00:00.000Z",
      ]);
    });

    it("counts the skipped daily occurrences against count", () => {
      const event = {
        ...base,
        start: "2006-12-01T09:00:00",
        recurrenceRules: [{ frequency: "daily", count: 7310 }],
      };
      const found = expandEvent(
        event,
        at("2026-12-01"),
        at("2027-01-01"),
        "UTC",
      );
      expect(found).toHaveLength(5);
    });

    it("counts the skipped weekly occurrences against count", () => {
      const event = {
        ...base,
        start: "2006-12-04T09:00:00",
        recurrenceRules: [{ frequency: "weekly", count: 1046 }],
      };
      const found = expandEvent(
        event,
        at("2026-12-01"),
        at("2027-01-01"),
        "UTC",
      );
      expect(utcTimes(found)).toEqual([
        "2026-12-07T09:00:00.000Z",
        "2026-12-14T09:00:00.000Z",
      ]);
    });
  });
});
