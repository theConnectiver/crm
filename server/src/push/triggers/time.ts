// Time-zone arithmetic with Intl only (no dependency); DST-correct because
// the offset is always read from the zone's rules for the instant at hand.

export const PARIS = "Europe/Paris";

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

const offsetMs = (ts: number, timeZone: string): number => {
  const p = zonedParts(new Date(ts), timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(ts / 1000) * 1000;
};

/** The instant at which `timeZone`'s wall clock reads `local` (YYYY-MM-DDTHH:MM:SS). */
export function zonedToUtc(local: string, timeZone: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(local);
  if (!m) return undefined;
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
  try {
    let ts = wall - offsetMs(wall, timeZone);
    ts = wall - offsetMs(ts, timeZone); // second pass settles a DST edge
    return new Date(ts);
  } catch {
    return undefined; // unknown time zone
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` of `date` on the wall clock of `timeZone`. */
export function zonedDay(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** `HH:MM` of `date` on the wall clock of `timeZone`. */
export function zonedClock(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}
