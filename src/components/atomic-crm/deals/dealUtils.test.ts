import { commands } from "vitest/browser";

import {
  formatClosingDateInput,
  formatISODateString,
  parseClosingDateInput,
  isISODateString,
  isPastISODate,
  toISODateOnly,
  validateClosingDate,
} from "./dealUtils";

describe("validateClosingDate", () => {
  it.each(["1900-01-01", "2026-09-30", "2900-12-31", "", null])(
    "accepts %j",
    (value) => {
      expect(validateClosingDate(value)).toBeUndefined();
    },
  );

  it.each(["1899-12-31", "2901-01-01", "20250-12-31"])(
    "rejects %s, which the database check refuses",
    (value) => {
      expect(validateClosingDate(value)).toBe("resources.deals.invalid_date");
    },
  );
});

describe("isISODateString", () => {
  it("accepts a YYYY-MM-DD date", () => {
    expect(isISODateString("2024-06-15")).toBe(true);
  });

  it.each([
    ["a 5-digit year Postgres accepts", "20250-12-31"],
    ["a BC date", "2025-12-31 BC"],
    ["infinity", "infinity"],
    ["null", null],
    ["undefined", undefined],
  ])("rejects %s", (_, value) => {
    expect(isISODateString(value)).toBe(false);
  });
});

describe("formatISODateString", () => {
  let originalTimezone: string;

  beforeEach(() => {
    originalTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  });

  afterEach(async () => {
    await commands.setTimezone(originalTimezone);
  });

  it("formats a valid ISO date string correctly", () => {
    const isoDate = "2024-06-15";
    const formattedDate = formatISODateString(isoDate);
    expect(formattedDate).toBe("Jun 15, 2024");
  });

  it("should not shift the date regardless of timezone", async () => {
    // Uses CDP (Emulation.setTimezoneOverride) to actually change the browser's
    // timezone at runtime so we can catch regressions where someone replaces the
    // manual date-component parse with new Date(isoString), which would shift
    // dates in negative-offset timezones like America/New_York.
    const isoDate = "2024-06-15";
    await commands.setTimezone("America/New_York");
    expect(formatISODateString(isoDate)).toBe("Jun 15, 2024");

    await commands.setTimezone("Asia/Tokyo");
    expect(formatISODateString(isoDate)).toBe("Jun 15, 2024");

    await commands.setTimezone("UTC");
    expect(formatISODateString(isoDate)).toBe("Jun 15, 2024");

    await commands.setTimezone("Pacific/Auckland");
    expect(formatISODateString(isoDate)).toBe("Jun 15, 2024");
  });

  it.each(["invalid-date", "15-06-2024", "20250-12-31"])(
    "returns null for %s, which is not a YYYY-MM-DD date",
    (value) => {
      expect(formatISODateString(value)).toBeNull();
    },
  );
});

describe("closing date field", () => {
  it.each([
    ["05/03/2030", "2030-03-05"],
    ["5/3/2030", "2030-03-05"],
    ["05032030", "2030-03-05"],
    ["2030-03-05", "2030-03-05"],
    ["  ", null],
    ["", null],
  ])("reads %j as %j", (typed, expected) => {
    expect(parseClosingDateInput(typed)).toBe(expected);
  });

  it.each(["31/02/2030", "05/13/2030", "05/03", "demain", "5/3/30"])(
    "keeps %j as typed so the validator refuses it",
    (typed) => {
      const kept = parseClosingDateInput(typed);
      expect(kept).toBe(typed);
      expect(validateClosingDate(kept)).toBe("resources.deals.invalid_date");
    },
  );

  it("shows a stored date as jj/mm/aaaa and anything else as it is", () => {
    expect(formatClosingDateInput("2030-03-05")).toBe("05/03/2030");
    expect(formatClosingDateInput(null)).toBe("");
    expect(formatClosingDateInput("05/03")).toBe("05/03");
  });
});

describe("isPastISODate", () => {
  const now = new Date(2030, 2, 5, 15, 0, 0);

  it("is true for a day before today", () => {
    expect(isPastISODate("2030-03-04", now)).toBe(true);
  });

  it("is false for today, whatever the hour", () => {
    expect(isPastISODate("2030-03-05", now)).toBe(false);
  });

  it("is false for a day after today", () => {
    expect(isPastISODate("2030-03-06", now)).toBe(false);
  });

  it.each([null, undefined, "", "demain", "05/03/2030"])(
    "is false for %j, which is not an ISO date",
    (value) => {
      expect(isPastISODate(value, now)).toBe(false);
    },
  );
});

describe("closing dates written as a full ISO date-time", () => {
  it("keeps the written day of a date-time with milliseconds and a zone", () => {
    expect(toISODateOnly("2030-03-05T00:00:00.000Z")).toBe("2030-03-05");
    expect(toISODateOnly("2030-03-05T23:59:59+02:00")).toBe("2030-03-05");
    expect(toISODateOnly("2030-03-05T10:30")).toBe("2030-03-05");
  });

  it("returns the day of a plain date and null for anything else", () => {
    expect(toISODateOnly("2030-03-05")).toBe("2030-03-05");
    expect(toISODateOnly("20250-12-31")).toBeNull();
    expect(toISODateOnly("05/03/2030")).toBeNull();
    expect(toISODateOnly(null)).toBeNull();
    expect(toISODateOnly(12)).toBeNull();
  });

  it("accepts a date-time inside the allowed range and refuses one outside", () => {
    expect(validateClosingDate("2030-03-05T00:00:00.000Z")).toBeUndefined();
    expect(validateClosingDate("1800-01-01T00:00:00.000Z")).toBe(
      "resources.deals.invalid_date",
    );
  });

  it("shows a date-time in the form field as jj/mm/aaaa", () => {
    expect(formatClosingDateInput("2030-03-05T00:00:00.000Z")).toBe(
      "05/03/2030",
    );
  });
});
