/**
 * Formats a task due date for the given application locale: day, month and
 * year with two digits for the day and month, then the time on a 24-hour
 * clock without seconds (fr: "29/11/2026 23:04"). A date-only value
 * ("2026-11-29") has no time of day, so it is shown without one.
 */
export const formatDueDate = (
  value: string | null | undefined,
  locale: string,
): string => {
  // A task made from a mail has no due date.
  if (!value) return "";
  const isDateOnly = value.length <= 10;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(isDateOnly
      ? { timeZone: "UTC" }
      : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  });
};
