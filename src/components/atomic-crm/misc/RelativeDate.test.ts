import { describe, expect, it } from "vitest";
import { formatLocalizedDate, formatRelativeDate } from "./RelativeDate";

describe("date formats", () => {
  it("writes an old date in French as day, short month, year", () => {
    expect(formatRelativeDate("2025-01-01T09:00:00.000Z", "fr")).toBe(
      "1 janv. 2025",
    );
  });

  it("writes a creation date in French with a short month", () => {
    expect(formatLocalizedDate("2025-03-15T09:00:00.000Z", "fr")).toBe(
      "15 mars 2025",
    );
  });

  it("never writes the US numeric form for an old French date", () => {
    expect(formatRelativeDate("2025-01-01T09:00:00.000Z", "fr")).not.toMatch(
      /^\d+\/\d+\/\d+$/,
    );
  });
});
