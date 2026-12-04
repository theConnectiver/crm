import type { MessageQuery } from "../mailbox-switch/mailApi";

/** The advanced filters. Dates are `YYYY-MM-DD` day values from the date fields. */
export type ListFilters = {
  unreadOnly: boolean;
  from: string;
  subject: string;
  withAttachment: boolean;
  starred: boolean;
  /** First day included. */
  after: string;
  /** Last day included. */
  before: string;
};

export const NO_FILTERS: ListFilters = {
  unreadOnly: false,
  from: "",
  subject: "",
  withAttachment: false,
  starred: false,
  after: "",
  before: "",
};

export const hasAdvancedFilters = (f: ListFilters): boolean =>
  f.from.trim() !== "" ||
  f.subject.trim() !== "" ||
  f.withAttachment ||
  f.starred ||
  f.after !== "" ||
  f.before !== "";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PARIS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Europe/Paris offset from UTC at an instant, in ms (DST aware). */
function parisOffset(ms: number): number {
  const p = Object.fromEntries(
    PARIS.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]),
  );
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(ms / 1000) * 1000;
}

/** The UTC instant of 00:00 Europe/Paris on a `YYYY-MM-DD` day. */
function parisMidnight(day: string): string | undefined {
  if (!DAY.test(day)) return undefined;
  const utcMidnight = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(utcMidnight)) return undefined;
  // Paris changes offset at 01:00 UTC, never near its own midnight: two passes settle it.
  const first = utcMidnight - parisOffset(utcMidnight);
  const instant = utcMidnight - parisOffset(first);
  return new Date(instant).toISOString().replace(".000Z", "Z");
}

/**
 * The server-side query parameters of the filters: the server filters the whole
 * folder (JMAP Email/query), so a match beyond the loaded page is never missed.
 * A day is read as a Europe/Paris day, whatever the machine zone.
 */
export function filtersToQuery(
  f: ListFilters,
): Pick<
  MessageQuery,
  | "hasAttachment"
  | "unread"
  | "starred"
  | "after"
  | "before"
  | "from"
  | "subject"
> {
  const flag = (on: boolean) => (on ? true : undefined);
  const nextDayStart = (d: string) => {
    if (!DAY.test(d)) return undefined;
    const next = new Date(`${d}T00:00:00Z`);
    if (Number.isNaN(next.getTime())) return undefined;
    next.setUTCDate(next.getUTCDate() + 1);
    return parisMidnight(next.toISOString().slice(0, 10));
  };
  return {
    hasAttachment: flag(f.withAttachment),
    unread: flag(f.unreadOnly),
    starred: flag(f.starred),
    after: parisMidnight(f.after),
    before: nextDayStart(f.before),
    from: f.from.trim() || undefined,
    subject: f.subject.trim() || undefined,
  };
}
