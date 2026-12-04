import { formatDueDate } from "./formatDueDate";

describe("formatDueDate", () => {
  it("formats a timestamp as dd/mm/yyyy hh:mm on a 24-hour clock in French", () => {
    const value = new Date(2026, 10, 29, 23, 4, 12).toISOString();

    expect(formatDueDate(value, "fr")).toMatch(/^29\/11\/2026,? 23:04$/);
  });

  it("shows no seconds and no AM/PM marker", () => {
    const value = new Date(2026, 0, 5, 9, 7, 59).toISOString();

    expect(formatDueDate(value, "fr")).not.toMatch(/AM|PM|:\d{2}:\d{2}/);
  });

  it("shows a date-only value without a time of day", () => {
    expect(formatDueDate("2026-12-02", "fr")).toBe("02/12/2026");
  });

  it("returns an empty string for an invalid value", () => {
    expect(formatDueDate("not a date", "fr")).toBe("");
  });

  it("returns an empty string when the task has no due date", () => {
    expect(formatDueDate(null, "fr")).toBe("");
  });
});
