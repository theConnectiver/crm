import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { formatRelativeDue } from "./formatRelativeDue";

// Saturday 5 December 2026, 10:00 local time.
const now = new Date(2026, 11, 5, 10, 0, 0);
const translate = (key: string, options?: Record<string, unknown>) =>
  i18nProvider.translate(key, options);

describe("formatRelativeDue", () => {
  beforeAll(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterAll(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("says Aujourd’hui for a date due today, not overdue", () => {
    expect(formatRelativeDue("2026-12-05", "fr", translate, now)).toEqual({
      text: "Aujourd’hui",
      isOverdue: false,
    });
  });

  it("says Demain for tomorrow", () => {
    expect(formatRelativeDue("2026-12-06", "fr", translate, now)?.text).toBe(
      "Demain",
    );
  });

  it("says Dans N j up to six days ahead", () => {
    expect(formatRelativeDue("2026-12-08", "fr", translate, now)?.text).toBe(
      "Dans 3 j",
    );
    expect(formatRelativeDue("2026-12-11", "fr", translate, now)?.text).toBe(
      "Dans 6 j",
    );
  });

  it("shows the date from a week ahead", () => {
    expect(formatRelativeDue("2026-12-12", "fr", translate, now)).toEqual({
      text: "12/12/2026",
      isOverdue: false,
    });
  });

  it("says En retard de N j and flags it overdue once the day is past", () => {
    expect(formatRelativeDue("2026-12-03", "fr", translate, now)).toEqual({
      text: "En retard de 2 j",
      isOverdue: true,
    });
    expect(formatRelativeDue("2026-12-04", "fr", translate, now)?.text).toBe(
      "En retard de 1 j",
    );
  });

  it("keeps the time of a timestamp on a 24-hour clock", () => {
    const today = new Date(2026, 11, 5, 14, 30).toISOString();
    const tomorrow = new Date(2026, 11, 6, 9, 5).toISOString();

    expect(formatRelativeDue(today, "fr", translate, now)?.text).toBe(
      "Aujourd’hui, 14:30",
    );
    expect(formatRelativeDue(tomorrow, "fr", translate, now)?.text).toBe(
      "Demain, 09:05",
    );
  });

  it("drops the time of an overdue timestamp", () => {
    const late = new Date(2026, 11, 3, 9, 0).toISOString();

    expect(formatRelativeDue(late, "fr", translate, now)).toEqual({
      text: "En retard de 2 j",
      isOverdue: true,
    });
  });

  it("returns null when there is no due date or it is unreadable", () => {
    expect(formatRelativeDue(null, "fr", translate, now)).toBeNull();
    expect(formatRelativeDue("not a date", "fr", translate, now)).toBeNull();
  });
});
