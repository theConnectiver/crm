import type { CalendarInfo } from "./calendarApi";

/** A name the person cannot use: empty, an address, or the server's default label. */
const isRaw = (name: string | undefined): boolean =>
  !name?.trim() || name.includes("@") || /^stalwart\b/i.test(name.trim());

/**
 * The name shown for each calendar. A name that is an address or a server
 * label becomes `fallback` (numbered when several calendars need it); an
 * ordinary name is kept as it is.
 */
export const readableNames = (
  calendars: CalendarInfo[],
  fallback: string,
): Record<string, string> => {
  let unnamed = 0;
  return Object.fromEntries(
    calendars.map((calendar) => {
      if (!isRaw(calendar.name)) return [calendar.id, calendar.name!.trim()];
      unnamed += 1;
      return [
        calendar.id,
        unnamed === 1 ? fallback : `${fallback} (${unnamed})`,
      ];
    }),
  );
};
