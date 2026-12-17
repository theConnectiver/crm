import { describe, expect, it } from "vitest";

import { decodeFilters, encodeFilters } from "./contactGrid";

// Wednesday 2026-12-16, midday, in the test machine's timezone.
const wednesday = new Date(2026, 11, 16, 12, 0, 0);
const thursday = new Date(2026, 11, 17, 12, 0, 0);

describe("relative last-seen filters in saved views", () => {
  it("stores the Today preset as a token and resolves it on the recall day", () => {
    const today = {
      "last_seen@gte": new Date(2026, 11, 15, 23, 59, 59, 999).toISOString(),
    };

    const stored = encodeFilters(today, wednesday);
    const recalled = decodeFilters(stored, thursday);

    expect(stored["last_seen@gte"]).toBe("@today");
    expect(recalled["last_seen@gte"]).toBe(
      new Date(2026, 11, 16, 23, 59, 59, 999).toISOString(),
    );
  });

  it("resolves This week to the Monday of the recall week", () => {
    const recalled = decodeFilters({ "last_seen@gte": "@this_week" }, thursday);

    expect(recalled["last_seen@gte"]).toBe(
      new Date(2026, 11, 14, 0, 0, 0, 0).toISOString(),
    );
  });

  it("keeps an absolute date absolute, so views saved before tokens still decode", () => {
    const old = { "last_seen@gte": "2026-12-03T08:30:00.000Z", status: "hot" };

    expect(decodeFilters(old, thursday)).toEqual(old);
    expect(encodeFilters(old, thursday)).toEqual(old);
  });

  it("does not treat a token as a date on another field", () => {
    expect(decodeFilters({ q: "@today" }, thursday)).toEqual({ q: "@today" });
  });
});
