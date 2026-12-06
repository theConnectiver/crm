import {
  dayLabel,
  formatClock,
  formatStamp,
  lastExchangeLabel,
} from "./timelineFormat";

const translate = (key: string, options?: Record<string, unknown>) =>
  options ? `${key} ${JSON.stringify(options)}` : key;
// Wednesday 9 December 2026, local time.
const now = new Date(2026, 11, 9, 12, 0);
const at = (y: number, m: number, d: number, h = 14, min = 2) =>
  new Date(y, m, d, h, min).getTime();

describe("formatStamp", () => {
  it("names the weekday within the last seven days", () => {
    expect(formatStamp(at(2026, 11, 8), now, "fr")).toBe("mardi 14:02");
    expect(formatStamp(at(2026, 11, 8), now, "en")).toBe("Tuesday 14:02");
  });

  it("gives the date for an older mail of this year and the year for another year", () => {
    expect(formatStamp(at(2026, 10, 20, 9, 5), now, "fr")).toBe(
      "20 nov. 09:05",
    );
    expect(formatStamp(at(2025, 11, 31, 10, 0), now, "fr")).toBe(
      "31 déc. 2025 10:00",
    );
  });
});

describe("formatClock", () => {
  it("is the 24 hour clock with two digits", () => {
    expect(formatClock(at(2026, 11, 9, 7, 5))).toBe("07:05");
  });
});

describe("dayLabel", () => {
  it("says today and yesterday through the catalogue", () => {
    expect(dayLabel(at(2026, 11, 9), now, "fr", translate)).toBe(
      "crm.hub.timeline.today",
    );
    expect(dayLabel(at(2026, 11, 8), now, "fr", translate)).toBe(
      "crm.hub.timeline.yesterday",
    );
  });

  it("writes the weekday and day of an older date, with the year in another year", () => {
    expect(dayLabel(at(2026, 10, 20), now, "fr", translate)).toBe(
      "vendredi 20 novembre",
    );
    expect(dayLabel(at(2025, 11, 31), now, "fr", translate)).toBe(
      "31 décembre 2025",
    );
  });
});

describe("lastExchangeLabel", () => {
  const ago = (ms: number) => now.getTime() - ms;
  it.each([
    [30_000, "crm.hub.timeline.last_exchange.just_now"],
    [5 * 60_000, 'crm.hub.timeline.last_exchange.minutes {"n":5}'],
    [2 * 3_600_000, 'crm.hub.timeline.last_exchange.hours {"n":2}'],
    [3 * 86_400_000, 'crm.hub.timeline.last_exchange.days {"n":3}'],
  ])("reads %i ms ago as %s", (delta, expected) => {
    expect(lastExchangeLabel(ago(delta), now, "fr", translate)).toBe(expected);
  });

  it("gives the date after a week", () => {
    expect(lastExchangeLabel(ago(10 * 86_400_000), now, "fr", translate)).toBe(
      'crm.hub.timeline.last_exchange.date {"date":"29 nov. 2026"}',
    );
  });
});
