// Time zone resolution for inbound iCalendar times: an IANA name (also behind
// a Windows name or a Tzfile path prefix) through `Intl`, else the offsets a
// VTIMEZONE of the message itself declares. Pure functions, no I/O.

/** Offset of a zone in minutes at a UTC instant (ms), or null. */
export type OffsetFn = (utcMs: number) => number | null;

/** Windows zone names Exchange and Outlook send, mapped to IANA. */
const WINDOWS_ZONES = new Map<string, string>(
  Object.entries({
    UTC: "UTC",
    "Romance Standard Time": "Europe/Paris",
    "W. Europe Standard Time": "Europe/Berlin",
    "Central Europe Standard Time": "Europe/Budapest",
    "Central European Standard Time": "Europe/Warsaw",
    "GMT Standard Time": "Europe/London",
    "Greenwich Standard Time": "Atlantic/Reykjavik",
    "E. Europe Standard Time": "Europe/Chisinau",
    "FLE Standard Time": "Europe/Kiev",
    "GTB Standard Time": "Europe/Bucharest",
    "Russian Standard Time": "Europe/Moscow",
    "Turkey Standard Time": "Europe/Istanbul",
    "Eastern Standard Time": "America/New_York",
    "Central Standard Time": "America/Chicago",
    "Mountain Standard Time": "America/Denver",
    "Pacific Standard Time": "America/Los_Angeles",
    "US Mountain Standard Time": "America/Phoenix",
    "Alaskan Standard Time": "America/Anchorage",
    "Atlantic Standard Time": "America/Halifax",
    "SA Pacific Standard Time": "America/Bogota",
    "E. South America Standard Time": "America/Sao_Paulo",
    "Argentina Standard Time": "America/Argentina/Buenos_Aires",
    "India Standard Time": "Asia/Kolkata",
    "China Standard Time": "Asia/Shanghai",
    "Tokyo Standard Time": "Asia/Tokyo",
    "Korea Standard Time": "Asia/Seoul",
    "Singapore Standard Time": "Asia/Singapore",
    "Arabian Standard Time": "Asia/Dubai",
    "Israel Standard Time": "Asia/Jerusalem",
    "South Africa Standard Time": "Africa/Johannesburg",
    "Egypt Standard Time": "Africa/Cairo",
    "W. Central Africa Standard Time": "Africa/Lagos",
    "AUS Eastern Standard Time": "Australia/Sydney",
    "New Zealand Standard Time": "Pacific/Auckland",
  }),
);

const MAX_FORMATTERS = 256;
const MAX_ZONE_NAME = 64;
const formatters = new Map<string, Intl.DateTimeFormat>();

/** A cached formatter for a valid zone name; null for an invalid or overlong one (never cached). */
function formatterFor(zone: string): Intl.DateTimeFormat | null {
  if (zone.length > MAX_ZONE_NAME) return null;
  const cached = formatters.get(zone);
  if (cached) return cached;
  try {
    const made = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(zone, made);
    return made;
  } catch {
    return null;
  }
}

function ianaOffset(zone: string): OffsetFn | null {
  const format = formatterFor(zone);
  if (!format) return null;
  return (utcMs) => {
    const p: Record<string, number> = {};
    for (const part of format.formatToParts(new Date(utcMs))) {
      if (part.type !== "literal") p[part.type] = Number(part.value);
    }
    const asLocal = Date.UTC(
      p.year!,
      p.month! - 1,
      p.day!,
      p.hour!,
      p.minute!,
      p.second!,
    );
    return Math.round((asLocal - Math.floor(utcMs / 1000) * 1000) / 60_000);
  };
}

/** `+0100` or `-0530` (also with seconds) to minutes. */
function parseOffset(value: string | undefined): number | null {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec((value ?? "").trim());
  if (!m) return null;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** One STANDARD or DAYLIGHT block of a VTIMEZONE, already read. */
export type Observance = {
  /** DTSTART read as a local wall time, in ms as if UTC. */
  startLocalMs: number;
  offsetFromMin: number;
  offsetToMin: number;
  /** Yearly rule: month 1-12 and either `nth` weekday or a month day. */
  rule: { month: number; weekday?: number; nth?: number; day?: number } | null;
};

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/** Parse the RRULE of an observance; null when it is not a yearly rule we read. */
export function observanceRule(rrule: string | undefined): Observance["rule"] {
  if (!rrule) return null;
  const parts = new Map<string, string>();
  for (const piece of rrule.split(";", 20)) {
    const eq = piece.indexOf("=");
    if (eq > 0)
      parts.set(piece.slice(0, eq).toUpperCase(), piece.slice(eq + 1));
  }
  if (parts.get("FREQ")?.toUpperCase() !== "YEARLY") return null;
  const month = Number(parts.get("BYMONTH"));
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const byDay = /^(-?\d)(SU|MO|TU|WE|TH|FR|SA)$/.exec(parts.get("BYDAY") ?? "");
  if (byDay) {
    return {
      month,
      nth: Number(byDay[1]),
      weekday: WEEKDAYS.indexOf(byDay[2]!),
    };
  }
  const day = Number(parts.get("BYMONTHDAY"));
  return Number.isInteger(day) && day >= 1 && day <= 31 ? { month, day } : null;
}

/** Day of month of the nth (or last, nth = -1) weekday of a month. */
function nthWeekday(year: number, month: number, weekday: number, nth: number) {
  if (nth > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
  }
  const last = new Date(Date.UTC(year, month, 0));
  return last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7);
}

/** Offset function from the observances a message declares in its VTIMEZONE. */
export function offsetFromObservances(list: Observance[]): OffsetFn | null {
  if (list.length === 0) return null;
  return (utcMs) => {
    const year = new Date(utcMs).getUTCFullYear();
    let best: { at: number; offset: number } | null = null;
    for (const o of list) {
      const onsets: number[] = [];
      if (o.rule) {
        for (const y of [year - 1, year, year + 1]) {
          const day =
            o.rule.day ??
            nthWeekday(y, o.rule.month, o.rule.weekday ?? 0, o.rule.nth ?? 1);
          const time =
            ((o.startLocalMs % 86_400_000) + 86_400_000) % 86_400_000;
          const local = Date.UTC(y, o.rule.month - 1, day) + time;
          if (local >= o.startLocalMs)
            onsets.push(local - o.offsetFromMin * 60_000);
        }
      } else {
        onsets.push(o.startLocalMs - o.offsetFromMin * 60_000);
      }
      for (const at of onsets) {
        if (at <= utcMs && (!best || at > best.at)) {
          best = { at, offset: o.offsetToMin };
        }
      }
    }
    return best ? best.offset : list[0]!.offsetFromMin;
  };
}

export const offsetOf = parseOffset;

/** Offset function of a TZID: IANA or Windows name, else the VTIMEZONE. */
export function resolveZone(
  tzid: string,
  fromVtimezone: () => OffsetFn | null,
  locationHint?: string,
): { name: string; offset: OffsetFn } | null {
  const tail = tzid.split("/").slice(-2).join("/");
  const windows = WINDOWS_ZONES.get(tzid);
  const candidates = [tzid, windows, tail, locationHint].filter(
    (c): c is string => typeof c === "string" && c !== "",
  );
  for (const name of candidates) {
    const offset = ianaOffset(name);
    if (offset) return { name: windows ?? name, offset };
  }
  const offset = fromVtimezone();
  return offset ? { name: tzid.slice(0, MAX_ZONE_NAME), offset } : null;
}

/** Wall time (ms as if UTC) to the UTC instant, given the zone offset. */
export function localToUtcMs(localMs: number, offset: OffsetFn): number | null {
  const first = offset(localMs);
  if (first === null) return null;
  const guess = localMs - first * 60_000;
  const second = offset(guess);
  return second === null ? null : localMs - second * 60_000;
}
