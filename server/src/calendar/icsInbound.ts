// Reader of an inbound iMIP `text/calendar` part (RFC 5545 / RFC 5546) into a
// typed invitation. The input is hostile: size, line, depth, attendee and text
// lengths are capped, every scan is linear (no regex on unbounded input with
// nested quantifiers), values are plain text (never HTML). It never throws on
// bad input; it returns a typed error.

import {
  localToUtcMs,
  observanceRule,
  offsetFromObservances,
  offsetOf,
  resolveZone,
  type Observance,
  type OffsetFn,
} from "./icsZones.ts";

export const MAX_ICS_BYTES = 256 * 1024;
const MAX_LINES = 4000;
const MAX_LINE_CHARS = 4096;
const MAX_DEPTH = 6;
export const MAX_ATTENDEES = 100;
const MAX_TEXT = 500;
const MAX_ADDRESS = 254;
const MAX_YEAR = 9999;

export type InvitationError =
  | "too_large"
  | "too_many_lines"
  | "too_many_attendees"
  | "malformed"
  | "no_event"
  | "unsupported_timezone";

export type InvitationMethod =
  | "PUBLISH"
  | "REQUEST"
  | "REPLY"
  | "ADD"
  | "CANCEL"
  | "REFRESH"
  | "COUNTER"
  | "DECLINECOUNTER";

export type InvitationTime = {
  /** UTC, `YYYY-MM-DDTHH:MM:SSZ`. */
  utc: string;
  /** Wall time as written, `YYYY-MM-DDTHH:MM:SS`, or `YYYY-MM-DD` for a day. */
  local: string;
  /** IANA name when known, the TZID as sent otherwise, `UTC`, or null (floating). */
  zone: string | null;
};

export type InvitationPerson = { email: string; name: string | null };

export type Invitation = {
  method: InvitationMethod | null;
  uid: string;
  sequence: number;
  status: "confirmed" | "tentative" | "cancelled" | null;
  allDay: boolean;
  start: InvitationTime;
  /** Exclusive end for an all-day event, as in iCalendar. */
  end: InvitationTime;
  summary: string;
  location: string | null;
  organizer: InvitationPerson | null;
  attendees: (InvitationPerson & { partstat: string })[];
  recurrence: {
    freq: string;
    interval: number;
    count: number | null;
    until: string | null;
    byDay: string[];
  } | null;
};

export type ParsedInvitation =
  { ok: true; invitation: Invitation } | { ok: false; error: InvitationError };

type Line = { name: string; params: Map<string, string>; value: string };
type Comp = { name: string; props: Line[]; children: Comp[] };

const METHODS = new Set<string>([
  "PUBLISH",
  "REQUEST",
  "REPLY",
  "ADD",
  "CANCEL",
  "REFRESH",
  "COUNTER",
  "DECLINECOUNTER",
]);
const PARTSTATS = new Set([
  "needs-action",
  "accepted",
  "declined",
  "tentative",
  "delegated",
  "completed",
  "in-process",
]);
const FREQS = new Set([
  "SECONDLY",
  "MINUTELY",
  "HOURLY",
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "YEARLY",
]);

class Reject extends Error {
  readonly code: InvitationError;
  constructor(code: InvitationError) {
    super(code);
    this.code = code;
  }
}

/** Unfold (RFC 5545 3.1) into content lines, each capped; linear. */
function unfold(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r\n|\n|\r/)) {
    const continued = raw.startsWith(" ") || raw.startsWith("\t");
    if (continued && out.length > 0) {
      const last = out.length - 1;
      if (out[last]!.length < MAX_LINE_CHARS) {
        out[last] = (out[last]! + raw.slice(1)).slice(0, MAX_LINE_CHARS);
      }
    } else if (raw !== "") {
      out.push(raw.slice(0, MAX_LINE_CHARS));
    }
    if (out.length > MAX_LINES) throw new Reject("too_many_lines");
  }
  return out;
}

function parseLine(raw: string): Line | null {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') quoted = !quoted;
    else if (c === ":" && !quoted) {
      colon = i;
      break;
    }
  }
  if (colon <= 0) return null;
  const pieces: string[] = [];
  let start = 0;
  quoted = false;
  for (let i = 0; i < colon; i++) {
    const c = raw[i];
    if (c === '"') quoted = !quoted;
    else if (c === ";" && !quoted) {
      pieces.push(raw.slice(start, i));
      start = i + 1;
    }
  }
  pieces.push(raw.slice(start, colon));
  const name = pieces[0]!.trim().toUpperCase();
  if (name === "") return null;
  const params = new Map<string, string>();
  for (const p of pieces.slice(1, 12)) {
    const eq = p.indexOf("=");
    if (eq > 0) {
      const value = p.slice(eq + 1);
      params.set(
        p.slice(0, eq).trim().toUpperCase(),
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2
          ? value.slice(1, -1)
          : value
        ).trim(),
      );
    }
  }
  return { name, params, value: raw.slice(colon + 1) };
}

function parseTree(lines: string[]): Comp | null {
  const root: Comp = { name: "", props: [], children: [] };
  const stack: Comp[] = [root];
  for (const raw of lines) {
    const line = parseLine(raw);
    if (!line) continue;
    const top = stack[stack.length - 1]!;
    if (line.name === "BEGIN") {
      if (stack.length > MAX_DEPTH) throw new Reject("malformed");
      const comp: Comp = {
        name: line.value.trim().toUpperCase(),
        props: [],
        children: [],
      };
      top.children.push(comp);
      stack.push(comp);
    } else if (line.name === "END") {
      if (stack.length > 1 && top.name === line.value.trim().toUpperCase()) {
        stack.pop();
      }
    } else {
      top.props.push(line);
    }
  }
  return root.children.find((c) => c.name === "VCALENDAR") ?? null;
}

/** Zero-width and bidirectional control characters, which can disguise text. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/;

/** Plain text: unescaped, control characters dropped, capped. No markup is kept as markup. */
function plain(value: string | undefined, max = MAX_TEXT): string {
  if (!value) return "";
  const unescaped = value.replace(/\\([nN;,])/g, (_, c: string) =>
    c === "n" || c === "N" ? " " : c,
  );
  let out = "";
  for (const ch of unescaped) {
    const n = ch.codePointAt(0)!;
    if (n < 32 || (n >= 127 && n <= 159) || INVISIBLE.test(ch)) continue;
    out += ch;
    if (out.length >= max) break;
  }
  return out.trim();
}

const first = (c: Comp, name: string) => c.props.find((p) => p.name === name);

function address(line: Line | undefined): InvitationPerson | null {
  if (!line) return null;
  const v = line.value.trim();
  if (v.length > MAX_ADDRESS + 7 || !/^mailto:/i.test(v)) return null;
  const email = v.slice(7).trim().toLowerCase();
  if (email === "" || email.length > MAX_ADDRESS || email.includes(" ")) {
    return null;
  }
  return { email, name: plain(line.params.get("CN"), 200) || null };
}

function timeOf(
  line: Line,
  root: Comp,
  zones: Map<string, ReturnType<typeof resolveZone>>,
): { time: InvitationTime; allDay: boolean; ms: number } {
  const value = line.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(
    value,
  );
  if (!m) throw new Reject("malformed");
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6]].map((x) =>
    Number(x ?? 0),
  ) as [number, number, number, number, number, number];
  if (y > MAX_YEAR) throw new Reject("malformed");
  const localMs = Date.UTC(y, mo - 1, d, h, mi, s);
  const back = new Date(localMs);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo - 1 ||
    back.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    s > 60
  ) {
    throw new Reject("malformed");
  }
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
  if (
    m[4] === undefined ||
    line.params.get("VALUE")?.toUpperCase() === "DATE"
  ) {
    return {
      time: {
        utc: `${iso(localMs)}Z`,
        local: iso(localMs).slice(0, 10),
        zone: null,
      },
      allDay: true,
      ms: localMs,
    };
  }
  if (m[7] === "Z") {
    return {
      time: { utc: `${iso(localMs)}Z`, local: iso(localMs), zone: "UTC" },
      allDay: false,
      ms: localMs,
    };
  }
  const tzid = line.params.get("TZID");
  if (!tzid) {
    // Floating time: no zone to apply, kept as written.
    return {
      time: { utc: `${iso(localMs)}Z`, local: iso(localMs), zone: null },
      allDay: false,
      ms: localMs,
    };
  }
  if (!zones.has(tzid)) zones.set(tzid, zoneFromCalendar(tzid, root));
  const zone = zones.get(tzid);
  const utc = zone ? localToUtcMs(localMs, zone.offset) : null;
  if (!zone || utc === null) throw new Reject("unsupported_timezone");
  return {
    time: { utc: `${iso(utc)}Z`, local: iso(localMs), zone: zone.name },
    allDay: false,
    ms: utc,
  };
}

function zoneFromCalendar(tzid: string, root: Comp) {
  const vtz = root.children.find(
    (c) => c.name === "VTIMEZONE" && first(c, "TZID")?.value.trim() === tzid,
  );
  const fromVtimezone = (): OffsetFn | null => {
    if (!vtz) return null;
    const list: Observance[] = [];
    for (const o of vtz.children) {
      if (o.name !== "STANDARD" && o.name !== "DAYLIGHT") continue;
      const start = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(
        first(o, "DTSTART")?.value.trim() ?? "",
      );
      const from = offsetOf(first(o, "TZOFFSETFROM")?.value);
      const to = offsetOf(first(o, "TZOFFSETTO")?.value);
      if (!start || from === null || to === null) continue;
      const [y, mo, d, h, mi, s] = start.slice(1).map(Number) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      list.push({
        startLocalMs: Date.UTC(y, mo - 1, d, h, mi, s),
        offsetFromMin: from,
        offsetToMin: to,
        rule: observanceRule(first(o, "RRULE")?.value),
      });
    }
    return offsetFromObservances(list);
  };
  return resolveZone(
    tzid,
    fromVtimezone,
    vtz ? first(vtz, "X-LIC-LOCATION")?.value.trim() : undefined,
  );
}

const DURATION =
  /^([+-])?P(?:(\d{1,4})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,5})H)?(?:(\d{1,5})M)?(?:(\d{1,5})S)?)?$/;

function durationMs(value: string): number | null {
  const m = DURATION.exec(value.trim());
  if (!m) return null;
  const [w, d, h, mi, s] = [m[2], m[3], m[4], m[5], m[6]].map((x) =>
    Number(x ?? 0),
  ) as [number, number, number, number, number];
  const ms = (((w * 7 + d) * 24 + h) * 60 + mi) * 60_000 + s * 1000;
  return m[1] === "-" ? -ms : ms;
}

function recurrenceOf(line: Line | undefined) {
  if (!line) return null;
  const parts = new Map<string, string>();
  for (const piece of line.value.split(";", 20)) {
    const eq = piece.indexOf("=");
    if (eq > 0)
      parts.set(piece.slice(0, eq).toUpperCase(), piece.slice(eq + 1));
  }
  const freq = (parts.get("FREQ") ?? "").toUpperCase();
  if (!FREQS.has(freq)) return null;
  const interval = Number(parts.get("INTERVAL") ?? 1);
  const count = parts.has("COUNT") ? Number(parts.get("COUNT")) : null;
  const until = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(
    parts.get("UNTIL") ?? "",
  );
  return {
    freq,
    interval:
      Number.isInteger(interval) && interval >= 1 && interval <= 1000
        ? interval
        : 1,
    count:
      count !== null && Number.isInteger(count) && count >= 1 && count <= 100000
        ? count
        : null,
    until: until
      ? `${until[1]}-${until[2]}-${until[3]}${until[4] ? `T${until[4]}:${until[5]}:${until[6]}Z` : ""}`
      : null,
    byDay: (parts.get("BYDAY") ?? "")
      .split(",", 7)
      .filter((d) => /^-?\d?(SU|MO|TU|WE|TH|FR|SA)$/.test(d)),
  };
}

/** Read an iCalendar text into an invitation, or say why it is not one. */
export function parseInvitation(text: string): ParsedInvitation {
  try {
    if (text.length > MAX_ICS_BYTES) throw new Reject("too_large");
    const calendar = parseTree(unfold(text));
    if (!calendar) throw new Reject("malformed");
    const events = calendar.children.filter((c) => c.name === "VEVENT");
    const event = events.find((e) => !first(e, "RECURRENCE-ID")) ?? events[0];
    if (!event) throw new Reject("no_event");

    const rawMethod =
      first(calendar, "METHOD")?.value.trim().toUpperCase() ?? "";
    const uid = plain(first(event, "UID")?.value, 255);
    const startLine = first(event, "DTSTART");
    if (uid === "" || !startLine) throw new Reject("malformed");

    const attendeeLines = event.props.filter((p) => p.name === "ATTENDEE");
    if (attendeeLines.length > MAX_ATTENDEES) {
      throw new Reject("too_many_attendees");
    }
    const attendees: Invitation["attendees"] = [];
    for (const l of attendeeLines) {
      const who = address(l);
      if (!who || attendees.some((a) => a.email === who.email)) continue;
      const stat = (l.params.get("PARTSTAT") ?? "").toLowerCase();
      attendees.push({
        ...who,
        partstat: PARTSTATS.has(stat) ? stat : "needs-action",
      });
    }

    const zones = new Map<string, ReturnType<typeof resolveZone>>();
    const start = timeOf(startLine, calendar, zones);
    const endLine = first(event, "DTEND");
    const durationLine = first(event, "DURATION");
    let end: ReturnType<typeof timeOf>;
    const iso = (ms: number) => new Date(ms).toISOString().slice(0, 19);
    if (endLine) {
      end = timeOf(endLine, calendar, zones);
    } else {
      const span = durationLine
        ? durationMs(durationLine.value)
        : start.allDay
          ? 86_400_000
          : 0;
      if (span === null || span < 0) throw new Reject("malformed");
      const ms = start.ms + span;
      end = {
        time: {
          utc: `${iso(ms)}Z`,
          local: start.allDay
            ? iso(ms).slice(0, 10)
            : iso(Date.parse(`${start.time.local}Z`) + span),
          zone: start.time.zone,
        },
        allDay: start.allDay,
        ms,
      };
    }
    if (
      end.ms < start.ms ||
      new Date(end.ms).getUTCFullYear() > MAX_YEAR ||
      Number.isNaN(end.ms)
    ) {
      throw new Reject("malformed");
    }

    const sequence = Number.parseInt(
      first(event, "SEQUENCE")?.value ?? "0",
      10,
    );
    const status = (first(event, "STATUS")?.value ?? "").trim().toUpperCase();
    return {
      ok: true,
      invitation: {
        method: METHODS.has(rawMethod) ? (rawMethod as InvitationMethod) : null,
        uid,
        sequence:
          Number.isInteger(sequence) && sequence >= 0 && sequence < 1_000_000
            ? sequence
            : 0,
        status:
          status === "CANCELLED"
            ? "cancelled"
            : status === "TENTATIVE"
              ? "tentative"
              : status === "CONFIRMED"
                ? "confirmed"
                : null,
        allDay: start.allDay,
        start: start.time,
        end: end.time,
        summary: plain(first(event, "SUMMARY")?.value),
        location: plain(first(event, "LOCATION")?.value) || null,
        organizer: address(first(event, "ORGANIZER")),
        attendees,
        recurrence: recurrenceOf(first(event, "RRULE")),
      },
    };
  } catch (error) {
    if (error instanceof Reject) return { ok: false, error: error.code };
    return { ok: false, error: "malformed" };
  }
}

export type LocalCopyState = "none" | "same" | "older" | "newer";

/** Compare the sequence of the local copy with the invitation's. */
export function compareLocalCopy(
  localSequence: number | null,
  invitationSequence: number,
): LocalCopyState {
  if (localSequence === null) return "none";
  if (localSequence === invitationSequence) return "same";
  return localSequence < invitationSequence ? "older" : "newer";
}
