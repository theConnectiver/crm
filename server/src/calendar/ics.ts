// Minimal iCalendar (RFC 5545) writer and reader for one appointment: a single
// VEVENT with an organizer and attendees. Only what CA4 needs; no recurrence.
// Times are UTC, all-day dates (`VALUE=DATE`) or a wall time with an IANA TZID
// (no VTIMEZONE is written; Stalwart and the zone resolver read the name).

import { localToUtcMs, resolveZone } from "./icsZones.ts";

export type PartStat = "accepted" | "declined" | "tentative" | "needs-action";
export type IcsStatus = "confirmed" | "tentative" | "cancelled";

export type IcsAttendee = {
  email: string;
  name: string | null;
  status: PartStat;
};

export type IcsEvent = {
  uid: string;
  title: string;
  /** UTC `YYYY-MM-DDTHH:MM:SSZ`, or `YYYY-MM-DD` when `allDay` (end exclusive). */
  start: string;
  end: string;
  allDay: boolean;
  /** IANA zone the wall time is written in; null for UTC and for all-day. */
  timeZone: string | null;
  location: string | null;
  description: string | null;
  status: IcsStatus;
  sequence: number;
  organizer: { email: string; name: string | null };
  /** Invited people, the organizer excluded. */
  attendees: IcsAttendee[];
};

const CRLF = "\r\n";
const PARTSTAT_TO_ICS: Record<PartStat, string> = {
  accepted: "ACCEPTED",
  declined: "DECLINED",
  tentative: "TENTATIVE",
  "needs-action": "NEEDS-ACTION",
};
const STATUS_TO_ICS: Record<IcsStatus, string> = {
  confirmed: "CONFIRMED",
  tentative: "TENTATIVE",
  cancelled: "CANCELLED",
};

/** Drop control characters other than tab and line breaks (NUL, C1 such as U+0085). */
const stripControl = (text: string) =>
  [...text]
    .filter((c) => {
      const n = c.charCodeAt(0);
      return (
        c === "\t" ||
        c === "\n" ||
        c === "\r" ||
        !(n < 32 || (n >= 127 && n <= 159))
      );
    })
    .join("");

const escapeText = (text: string) =>
  stripControl(text)
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");

const unescapeText = (text: string) =>
  text.replace(/\\([nN\\;,])/g, (_, c: string) =>
    c === "n" || c === "N" ? "\n" : c,
  );

/** A parameter value in double quotes: no quote, no control character. */
const quoteParam = (text: string) =>
  `"${[...text].filter((c) => c !== '"' && c.charCodeAt(0) >= 32).join("")}"`;

/** Fold a content line at 75 octets, continuation lines start with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (bytes + size > (out.length === 0 ? 75 : 74)) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join(CRLF + " ");
}

/** `2026-12-01T09:00:00Z` to `20261201T090000Z`. */
const toIcsTime = (utc: string) =>
  utc.replace(/[-:]/g, "").replace(/\.\d+/, "");
const fromIcsTime = (value: string): string | null => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null;
};

/** `2026-12-01` to `20261201`. */
const toIcsDate = (date: string) => date.replace(/-/g, "");

/** A real calendar date `YYYY-MM-DD` (rejects `2026-02-30`). */
export function isDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/** A UTC instant `YYYY-MM-DDTHH:MM:SS[.fff]Z`. */
export const isUtcInstant = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/** A zone name safe to write as a TZID parameter and known to `Intl`. */
export function isIanaZone(name: string): boolean {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(name)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const addOneDay = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

/** The DTSTART and DTEND lines: all-day dates, a zoned wall time, or UTC. */
function timeLines(event: IcsEvent): string[] {
  if (event.allDay) {
    return [
      `DTSTART;VALUE=DATE:${toIcsDate(event.start)}`,
      `DTEND;VALUE=DATE:${toIcsDate(event.end)}`,
    ];
  }
  const zone =
    event.timeZone && isIanaZone(event.timeZone)
      ? resolveZone(event.timeZone, () => null)
      : null;
  if (event.timeZone && zone) {
    const local = (utc: string): string | null => {
      const ms = Date.parse(utc);
      const offset = zone.offset(ms);
      return offset === null
        ? null
        : new Date(ms + offset * 60_000)
            .toISOString()
            .replace(/[-:]/g, "")
            .replace(/\.\d+Z$/, "");
    };
    const start = local(event.start);
    const end = local(event.end);
    if (start !== null && end !== null) {
      return [
        `DTSTART;TZID=${event.timeZone}:${start}`,
        `DTEND;TZID=${event.timeZone}:${end}`,
      ];
    }
  }
  return [`DTSTART:${toIcsTime(event.start)}`, `DTEND:${toIcsTime(event.end)}`];
}

const person = (
  property: "ORGANIZER" | "ATTENDEE",
  email: string,
  name: string | null,
  extra: string[],
) =>
  `${property}${[...extra, ...(name ? [`CN=${quoteParam(name)}`] : [])].map((p) => `;${p}`).join("")}:mailto:${email}`;

/** Write the appointment. The organizer is also an attendee who accepted, as in spike V1. */
export function buildIcs(
  event: IcsEvent,
  now = new Date(),
  method?: "REQUEST",
): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CRM//Appointments//EN",
    ...(method ? [`METHOD:${method}`] : []),
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${toIcsTime(now.toISOString())}`,
    ...timeLines(event),
    `SUMMARY:${escapeText(event.title)}`,
    ...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
    ...(event.description
      ? [`DESCRIPTION:${escapeText(event.description)}`]
      : []),
    `STATUS:${STATUS_TO_ICS[event.status]}`,
    `SEQUENCE:${event.sequence}`,
    person("ORGANIZER", event.organizer.email, event.organizer.name, []),
    person("ATTENDEE", event.organizer.email, event.organizer.name, [
      "PARTSTAT=ACCEPTED",
    ]),
    ...event.attendees.map((a) =>
      person("ATTENDEE", a.email, a.name, [
        "RSVP=TRUE",
        `PARTSTAT=${PARTSTAT_TO_ICS[a.status]}`,
      ]),
    ),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join(CRLF) + CRLF;
}

type Line = { name: string; params: Map<string, string>; value: string };

function parseLine(raw: string): Line | null {
  // The name and parameters end at the first colon outside double quotes.
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '"') quoted = !quoted;
    else if (raw[i] === ":" && !quoted) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = raw.slice(0, colon).match(/(?:[^;"]|"[^"]*")+/g) ?? [];
  const [name, ...rest] = head;
  if (!name) return null;
  const params = new Map<string, string>();
  for (const p of rest) {
    const eq = p.indexOf("=");
    if (eq > 0) {
      params.set(
        p.slice(0, eq).toUpperCase(),
        p.slice(eq + 1).replace(/^"|"$/g, ""),
      );
    }
  }
  return { name: name.toUpperCase(), params, value: raw.slice(colon + 1) };
}

const mailto = (value: string): string | null => {
  const m = /^mailto:(.+)$/i.exec(value.trim());
  return m ? m[1]!.toLowerCase() : null;
};

const partStat = (value: string | undefined): PartStat => {
  switch (value?.toUpperCase()) {
    case "ACCEPTED":
      return "accepted";
    case "DECLINED":
      return "declined";
    case "TENTATIVE":
      return "tentative";
    default:
      return "needs-action";
  }
};

type ReadTime = { value: string; allDay: boolean; zone: string | null };

/** A DTSTART or DTEND: UTC, `VALUE=DATE`, or a wall time with a resolvable TZID. */
function readTime(line: Line | undefined): ReadTime | null {
  if (!line) return null;
  const v = line.value.trim();
  if (line.params.get("VALUE")?.toUpperCase() === "DATE") {
    const d = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    const date = d ? `${d[1]}-${d[2]}-${d[3]}` : "";
    return isDateOnly(date) ? { value: date, allDay: true, zone: null } : null;
  }
  const utc = fromIcsTime(v);
  if (utc) return { value: utc, allDay: false, zone: null };
  const tzid = line.params.get("TZID");
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(v);
  if (!tzid || !m) return null;
  const zone = resolveZone(tzid, () => null);
  if (!zone) return null;
  const localMs = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    Number(m[6]),
  );
  const utcMs = localToUtcMs(localMs, zone.offset);
  if (utcMs === null) return null;
  return {
    value: new Date(utcMs).toISOString().replace(/\.\d+Z$/, "Z"),
    allDay: false,
    zone: zone.name,
  };
}

/** Read the first VEVENT of an iCalendar text; null when it has none or lacks a UID, title or times. */
export function parseIcs(text: string): IcsEvent | null {
  const unfolded = text.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  let inEvent = false;
  const lines: Line[] = [];
  for (const raw of unfolded) {
    if (raw.toUpperCase() === "BEGIN:VEVENT") {
      inEvent = true;
    } else if (raw.toUpperCase() === "END:VEVENT") {
      break;
    } else if (inEvent) {
      const line = parseLine(raw);
      if (line) lines.push(line);
    }
  }
  const one = (name: string) => lines.find((l) => l.name === name);
  const uid = one("UID")?.value;
  const startAt = readTime(one("DTSTART"));
  // RFC 5545: an all-day event without DTEND lasts one day.
  const endAt =
    startAt?.allDay && !one("DTEND")
      ? { value: addOneDay(startAt.value), allDay: true, zone: null }
      : readTime(one("DTEND"));
  const orgLine = one("ORGANIZER");
  const organizerEmail = orgLine ? mailto(orgLine.value) : null;
  if (
    !uid ||
    !startAt ||
    !endAt ||
    startAt.allDay !== endAt.allDay ||
    !organizerEmail
  ) {
    return null;
  }
  const textOf = (name: string) => {
    const v = one(name)?.value;
    return v === undefined || v === "" ? null : unescapeText(v);
  };
  const status = (one("STATUS")?.value ?? "").toUpperCase();
  const attendees: IcsAttendee[] = [];
  for (const l of lines.filter((x) => x.name === "ATTENDEE")) {
    const email = mailto(l.value);
    if (!email || email === organizerEmail) continue;
    if (attendees.some((a) => a.email === email)) continue;
    attendees.push({
      email,
      name: l.params.get("CN") || null,
      status: partStat(l.params.get("PARTSTAT")),
    });
  }
  const sequence = Number.parseInt(one("SEQUENCE")?.value ?? "0", 10);
  return {
    uid,
    title: textOf("SUMMARY") ?? "",
    start: startAt.value,
    end: endAt.value,
    allDay: startAt.allDay,
    timeZone: startAt.zone,
    location: textOf("LOCATION"),
    description: textOf("DESCRIPTION"),
    status:
      status === "CANCELLED"
        ? "cancelled"
        : status === "TENTATIVE"
          ? "tentative"
          : "confirmed",
    sequence: Number.isFinite(sequence) ? sequence : 0,
    organizer: {
      email: organizerEmail,
      name: orgLine?.params.get("CN") || null,
    },
    attendees,
  };
}
