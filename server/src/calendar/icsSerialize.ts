// A minimal JSCalendar -> iCalendar (RFC 5545) writer for the read-only feed.
// Covers what the CRM stores: title, start, duration, time zone, all-day,
// description, first location, status, privacy, free/busy and simple
// recurrence rules. Overrides and exceptions of a series are not exported.

type Json = Record<string, unknown>;

const CRLF = "\r\n";
const FEED_NAME = "CRM";

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** RFC 5545 TEXT escaping; a newline never survives, so no value can inject a line. */
const escapeText = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");

/** Lines are at most 75 octets; a continuation starts with one space. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += char;
    bytes += size;
  }
  out.push(current);
  return out.join(CRLF + " ");
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
const compact = (local: string) => local.replace(/[-:]/g, "");
const dateOf = (local: string) => compact(local.slice(0, 10));
const stamp = (ms: number) =>
  new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

const DURATION = /^P(?:\d+W|(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?)$/;
const TIME_ZONE = /^[A-Za-z0-9_+\-/]{1,100}$/;
const FREQUENCY = new Set([
  "yearly",
  "monthly",
  "weekly",
  "daily",
  "hourly",
  "minutely",
  "secondly",
]);
const DAY = new Set(["mo", "tu", "we", "th", "fr", "sa", "su"]);

/** RRULE from a JSCalendar recurrence rule; undefined when it is not understood. */
function rrule(rule: unknown, allDay: boolean): string | undefined {
  if (typeof rule !== "object" || rule === null) return undefined;
  const r = rule as Json;
  const frequency = text(r.frequency);
  if (!frequency || !FREQUENCY.has(frequency)) return undefined;
  const parts = [`FREQ=${frequency.toUpperCase()}`];
  if (Number.isInteger(r.interval) && (r.interval as number) > 1) {
    parts.push(`INTERVAL=${r.interval}`);
  }
  if (Number.isInteger(r.count) && (r.count as number) > 0) {
    parts.push(`COUNT=${r.count}`);
  }
  const until = text(r.until);
  if (until && LOCAL.test(until)) {
    parts.push(`UNTIL=${allDay ? dateOf(until) : `${compact(until)}Z`}`);
  }
  const byDay = Array.isArray(r.byDay)
    ? r.byDay.flatMap((d: unknown) => {
        const day = text((d as Json | null)?.day);
        if (!day || !DAY.has(day)) return [];
        const nth = (d as Json).nthOfPeriod;
        return [
          `${Number.isInteger(nth) ? String(nth) : ""}${day.toUpperCase()}`,
        ];
      })
    : [];
  if (byDay.length > 0) parts.push(`BYDAY=${byDay.join(",")}`);
  const numbers = (value: unknown) =>
    Array.isArray(value) ? value.filter((n) => Number.isInteger(n)) : [];
  const monthDays = numbers(r.byMonthDay);
  if (monthDays.length > 0) parts.push(`BYMONTHDAY=${monthDays.join(",")}`);
  const months = Array.isArray(r.byMonth)
    ? r.byMonth.filter((m) => typeof m === "string" && /^\d{1,2}$/.test(m))
    : [];
  if (months.length > 0) parts.push(`BYMONTH=${months.join(",")}`);
  return parts.join(";");
}

function firstLocationName(locations: unknown): string | undefined {
  if (typeof locations !== "object" || locations === null) return undefined;
  for (const place of Object.values(locations)) {
    const name = text((place as Json | null)?.name);
    if (name) return name;
  }
  return undefined;
}

const CLASSES: Record<string, string> = {
  public: "PUBLIC",
  private: "PRIVATE",
  secret: "CONFIDENTIAL",
};

/** One VEVENT as unfolded lines; an event with no id or valid start is skipped. */
function vevent(event: Json, nowMs: number): string[] | undefined {
  const id = text(event.id);
  const start = text(event.start);
  if (!id || !start || !LOCAL.test(start)) return undefined;
  const allDay = event.showWithoutTime === true;
  const zone = text(event.timeZone);
  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeText(id)}@crm`,
    `DTSTAMP:${stamp(nowMs)}`,
  ];

  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${dateOf(start)}`);
  } else if (zone === "UTC" || zone === "Etc/UTC") {
    lines.push(`DTSTART:${compact(start)}Z`);
  } else if (zone && TIME_ZONE.test(zone)) {
    lines.push(`DTSTART;TZID=${zone}:${compact(start)}`);
  } else {
    lines.push(`DTSTART:${compact(start)}`);
  }

  const duration = text(event.duration);
  const valid =
    duration !== undefined && DURATION.test(duration) && duration !== "P";
  // A date value takes whole days only.
  if (allDay)
    lines.push(
      `DURATION:${valid && !duration.includes("T") ? duration : "P1D"}`,
    );
  else if (valid) lines.push(`DURATION:${duration}`);

  const title = text(event.title);
  if (title) lines.push(`SUMMARY:${escapeText(title)}`);
  const description = text(event.description);
  if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
  const place = firstLocationName(event.locations);
  if (place) lines.push(`LOCATION:${escapeText(place)}`);
  const status = text(event.status);
  if (
    status === "confirmed" ||
    status === "tentative" ||
    status === "cancelled"
  ) {
    lines.push(`STATUS:${status.toUpperCase()}`);
  }
  const klass = CLASSES[text(event.privacy) ?? ""];
  if (klass) lines.push(`CLASS:${klass}`);
  if (event.freeBusyStatus === "free") lines.push("TRANSP:TRANSPARENT");
  for (const rule of Array.isArray(event.recurrenceRules)
    ? event.recurrenceRules
    : []) {
    const line = rrule(rule, allDay);
    if (line) lines.push(`RRULE:${line}`);
  }
  lines.push("END:VEVENT");
  return lines;
}

/** The whole calendar, CRLF-terminated lines, ready to serve as text/calendar. */
export function buildIcs(events: readonly Json[], nowMs: number): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CRM//ICS feed//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${FEED_NAME}`,
    ...events.flatMap((event) => vevent(event, nowMs) ?? []),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join(CRLF) + CRLF;
}
