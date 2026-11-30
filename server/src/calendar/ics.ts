// Minimal iCalendar (RFC 5545) writer and reader for one appointment: a single
// VEVENT with an organizer and attendees. Only what CA4 needs; no recurrence,
// no time zones (times are UTC).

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
  /** UTC, `YYYY-MM-DDTHH:MM:SSZ`. */
  start: string;
  end: string;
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

const person = (
  property: "ORGANIZER" | "ATTENDEE",
  email: string,
  name: string | null,
  extra: string[],
) =>
  `${property}${[...extra, ...(name ? [`CN=${quoteParam(name)}`] : [])].map((p) => `;${p}`).join("")}:mailto:${email}`;

/** Write the appointment. The organizer is also an attendee who accepted, as in spike V1. */
export function buildIcs(event: IcsEvent, now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CRM//Appointments//EN",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${toIcsTime(now.toISOString())}`,
    `DTSTART:${toIcsTime(event.start)}`,
    `DTEND:${toIcsTime(event.end)}`,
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
  const start = fromIcsTime(one("DTSTART")?.value ?? "");
  const end = fromIcsTime(one("DTEND")?.value ?? "");
  const orgLine = one("ORGANIZER");
  const organizerEmail = orgLine ? mailto(orgLine.value) : null;
  if (!uid || !start || !end || !organizerEmail) return null;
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
    start,
    end,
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
