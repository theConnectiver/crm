import { describe, expect, it } from "vitest";
import { nowMinutes, openingMinute, segmentsByDay } from "./layout";
import type { Occurrence } from "./recurrence";

const at = (iso: string) => Date.parse(`${iso}Z`);

const occurrence = (key: string, start: string, end: string, allDay = false) =>
  ({
    key,
    eventId: key,
    calendarId: "personal",
    title: key,
    startMs: at(start),
    endMs: at(end),
    allDay,
    status: "confirmed",
  }) satisfies Occurrence;

const week = ["2026-12-07", "2026-12-08", "2026-12-09"];

describe("nowMinutes", () => {
  it("counts the minutes from midnight in the display zone", () => {
    const ms = at("2026-12-10T14:30:00");

    expect(nowMinutes(ms, "UTC")).toBe(14 * 60 + 30);
    expect(nowMinutes(ms, "Europe/Paris")).toBe(15 * 60 + 30);
  });
});

describe("openingMinute", () => {
  it("opens on the earliest event rather than the current time when the view holds today", () => {
    const byDay = segmentsByDay(
      [occurrence("a", "2026-12-08T06:00:00", "2026-12-08T07:00:00")],
      "UTC",
    );

    expect(openingMinute(week, byDay, "2026-12-09", 13 * 60 + 5)).toBe(360);
  });

  it("opens on the current time when the view holds today and no timed event", () => {
    const byDay = segmentsByDay([], "UTC");

    expect(openingMinute(week, byDay, "2026-12-09", 13 * 60 + 5)).toBe(785);
  });

  it("opens on the earliest timed event of the view when today is elsewhere", () => {
    const byDay = segmentsByDay(
      [
        occurrence("late", "2026-12-07T16:00:00", "2026-12-07T17:00:00"),
        occurrence("early", "2026-12-09T09:15:00", "2026-12-09T10:00:00"),
        occurrence("day", "2026-12-08T00:00:00", "2026-12-09T00:00:00", true),
      ],
      "UTC",
    );

    expect(openingMinute(week, byDay, "2026-01-01", 600)).toBe(9 * 60 + 15);
  });

  it("opens on 08:00 when the view holds neither today nor a timed event", () => {
    const byDay = segmentsByDay(
      [occurrence("day", "2026-12-08T00:00:00", "2026-12-09T00:00:00", true)],
      "UTC",
    );

    expect(openingMinute(week, byDay, "2026-01-01", 600)).toBe(480);
  });
});
