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

/**
 * The server-side query parameters of the filters: the server filters the whole
 * folder (JMAP Email/query), so a match beyond the loaded page is never missed.
 * A day is read as a UTC day.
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
  const dayStart = (d: string) => (DAY.test(d) ? `${d}T00:00:00Z` : undefined);
  const nextDayStart = (d: string) => {
    if (!DAY.test(d)) return undefined;
    const next = new Date(`${d}T00:00:00Z`);
    if (Number.isNaN(next.getTime())) return undefined;
    next.setUTCDate(next.getUTCDate() + 1);
    return `${next.toISOString().slice(0, 10)}T00:00:00Z`;
  };
  return {
    hasAttachment: flag(f.withAttachment),
    unread: flag(f.unreadOnly),
    starred: flag(f.starred),
    after: dayStart(f.after),
    before: nextDayStart(f.before),
    from: f.from.trim() || undefined,
    subject: f.subject.trim() || undefined,
  };
}
