// Time zone arithmetic on top of Intl only (no calendar dependency). A "naive"
// value is a wall-clock date-time carried in UTC fields, so plain Date.UTC
// arithmetic moves it by calendar days without any daylight-saving surprise.

export type Fields = {
  y: number;
  m: number; // 1-12
  d: number;
  h: number;
  mi: number;
  s: number;
};

const formats = new Map<string, Intl.DateTimeFormat>();
const formatFor = (timeZone: string) => {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formats.set(timeZone, format);
  }
  return format;
};

export const isValidZone = (timeZone: string): boolean => {
  try {
    formatFor(timeZone);
    return true;
  } catch {
    return false;
  }
};

/** Wall-clock fields of an instant in a time zone. */
export function fieldsIn(ms: number, timeZone: string): Fields {
  const out: Record<string, number> = {};
  for (const part of formatFor(timeZone).formatToParts(new Date(ms))) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return {
    y: out.year!,
    m: out.month!,
    d: out.day!,
    h: out.hour! % 24,
    mi: out.minute!,
    s: out.second!,
  };
}

export const naiveMs = (f: Fields): number =>
  Date.UTC(f.y, f.m - 1, f.d, f.h, f.mi, f.s);

export const fromNaiveMs = (ms: number): Fields => {
  const date = new Date(ms);
  return {
    y: date.getUTCFullYear(),
    m: date.getUTCMonth() + 1,
    d: date.getUTCDate(),
    h: date.getUTCHours(),
    mi: date.getUTCMinutes(),
    s: date.getUTCSeconds(),
  };
};

/** The instant at which a time zone's wall clock shows these fields. */
export function instantAt(f: Fields, timeZone: string): number {
  const wall = naiveMs(f);
  const offsetAt = (ms: number) =>
    naiveMs(fieldsIn(ms, timeZone)) - Math.floor(ms / 1000) * 1000;
  const first = wall - offsetAt(wall);
  const second = wall - offsetAt(first);
  return second;
}

const two = (n: number) => String(n).padStart(2, "0");
export const dayKey = (f: Pick<Fields, "y" | "m" | "d">): string =>
  `${f.y}-${two(f.m)}-${two(f.d)}`;

export const parseDayKey = (key: string): Fields => {
  const [y, m, d] = key.split("-").map(Number);
  return { y: y!, m: m!, d: d!, h: 0, mi: 0, s: 0 };
};

export const addDays = (key: string, days: number): string =>
  dayKey(fromNaiveMs(naiveMs(parseDayKey(key)) + days * 86_400_000));

/** Monday = 0 ... Sunday = 6. */
export const weekdayOf = (key: string): number =>
  (new Date(naiveMs(parseDayKey(key))).getUTCDay() + 6) % 7;

export const startOfWeek = (key: string): string =>
  addDays(key, -weekdayOf(key));

/** `2026-12-01T09:00:00` to its fields. */
export function parseLocal(text: string): Fields | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return { y: y!, m: mo!, d: d!, h: h!, mi: mi!, s: s! };
}

export const formatLocal = (f: Fields): string =>
  `${dayKey(f)}T${two(f.h)}:${two(f.mi)}:${two(f.s)}`;

const DURATION =
  /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** ISO 8601 duration to milliseconds (0 when absent or malformed). */
export function durationMs(text: unknown): number {
  const m = typeof text === "string" ? DURATION.exec(text) : null;
  if (!m) return 0;
  const [w, d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  return (((w! * 7 + d!) * 24 + h!) * 60 + min!) * 60_000 + s! * 1000;
}

/** `09:00`: the clock of an instant in a time zone, 24-hour. */
export const clockIn = (ms: number, timeZone: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
