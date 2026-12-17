import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decodeFilters, encodeFilters, sanitizeColumns } from "./contactGrid";
import { getLastSeenPresets } from "./lastSeenPresets";

// Wednesday 2026-12-16, midday, in the test machine's timezone.
const wednesday = new Date(2026, 11, 16, 12, 0, 0);
const thursday = new Date(2026, 11, 17, 12, 0, 0);

describe("relative last-seen filters in saved views", () => {
  it("stores the Today preset as a token and resolves it on the recall day", () => {
    const today = {
      "last_seen@gte": new Date(2026, 11, 15, 23, 59, 59, 999).toISOString(),
      "last_seen_preset@gte": "@today",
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

describe("text filters in saved views", () => {
  it("keeps digit-only text filters unchanged across save and recall", () => {
    const view = {
      phone_number: "0612345678",
      reference: "12345678901234567890",
      postcode: "75001.50",
      "tags@cs": "[1,2]",
    };

    const recalled = decodeFilters(encodeFilters(view));

    expect(recalled).toMatchObject({
      phone_number: "0612345678",
      reference: "12345678901234567890",
      postcode: "75001.50",
    });
    expect(recalled["tags@cs"]).toEqual([1, 2]);
  });
});

describe("numeric filters in saved views", () => {
  it("restores numeric filters as numbers while a phone number stays text", () => {
    const view = {
      owner_id: 7,
      organization_id: 3,
      "nb_tasks@gt": 0,
      is_draft: 1,
      phone_number: "0612345678",
    };

    const recalled = decodeFilters(encodeFilters(view));

    expect(recalled).toEqual(view);
  });
});

describe("saved views recalled across time boundaries (Europe/Paris)", () => {
  const originalTz = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = "Europe/Paris";
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalTz;
  });

  const clickPreset = (label: string) => {
    const preset = getLastSeenPresets().find((p) => p.label.endsWith(label));
    return Object.fromEntries(
      Object.entries(preset!.value).filter(([, v]) => v !== undefined),
    );
  };
  const save = (label: string) => encodeFilters(clickPreset(label));

  it("moves This week to the next Monday after Sunday 23:30 -> Monday 00:30", () => {
    vi.setSystemTime(new Date(2027, 0, 3, 23, 30)); // Sunday
    const stored = save("this_week");

    vi.setSystemTime(new Date(2027, 0, 4, 0, 30)); // Monday
    const recalled = decodeFilters(stored);

    expect(stored["last_seen@gte"]).toBe("@this_week");
    expect(recalled["last_seen@gte"]).toBe(new Date(2027, 0, 4).toISOString());
  });

  it("keeps Today at local midnight across the DST change of 2027-03-28", () => {
    vi.setSystemTime(new Date(2027, 2, 27, 12)); // Saturday
    const stored = save("today");

    vi.setSystemTime(new Date(2027, 2, 28, 12)); // Sunday, clocks went forward
    const recalled = decodeFilters(stored);

    expect(recalled["last_seen@gte"]).toBe(
      new Date(2027, 2, 27, 23, 59, 59, 999).toISOString(),
    );
  });

  it("recalls Before this month as the month start when the 1st is a Monday", () => {
    vi.setSystemTime(new Date(2027, 1, 1, 12)); // Monday 2027-02-01
    const stored = save("before_this_month");

    vi.setSystemTime(new Date(2027, 1, 15, 12));
    const recalled = decodeFilters(stored);

    expect(stored["last_seen@lte"]).toBe("@this_month");
    expect(recalled["last_seen@lte"]).toBe(new Date(2027, 1, 1).toISOString());
  });

  it("stores a date typed without a preset as absolute", () => {
    vi.setSystemTime(new Date(2027, 1, 1, 12));
    const typed = { "last_seen@lte": new Date(2027, 1, 1).toISOString() };

    expect(encodeFilters(typed)).toEqual(typed);
  });
});

describe("saved column lists", () => {
  it("keeps the organization column of a saved view next to the new company column", () => {
    expect(
      sanitizeColumns(["name", "organization", "company", "owner"]),
    ).toEqual(["name", "organization", "company", "owner"]);
  });
});
