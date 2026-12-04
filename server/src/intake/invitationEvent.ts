// An iMIP invitation as a JSCalendar event (RFC 8984) for `CalendarEvent/set`,
// and the reverse reading of the organizer of a stored event. The event is
// stored as tentative; no scheduling message is requested, so the organizer
// receives nothing.

import type { Invitation } from "../calendar/icsInbound.ts";

type Json = Record<string, unknown>;

const DAY_MS = 86_400_000;
const DAYS: Record<string, string> = {
  SU: "su",
  MO: "mo",
  TU: "tu",
  WE: "we",
  TH: "th",
  FR: "fr",
  SA: "sa",
};
const PARTSTATS = new Set([
  "needs-action",
  "accepted",
  "declined",
  "tentative",
  "delegated",
]);

const isIana = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

const duration = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (seconds === 0) return "PT0S";
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s ? `${s}S` : ""}`;
};

/** When the event starts and how long it lasts, in JSCalendar terms. */
function timing(inv: Invitation): Json {
  if (inv.allDay) {
    const from = Date.parse(`${inv.start.local.slice(0, 10)}T00:00:00Z`);
    const to = Date.parse(`${inv.end.local.slice(0, 10)}T00:00:00Z`);
    const days = Math.max(1, Math.round((to - from) / DAY_MS));
    return {
      start: `${inv.start.local.slice(0, 10)}T00:00:00`,
      duration: `P${days}D`,
      showWithoutTime: true,
    };
  }
  const length = duration(Date.parse(inv.end.utc) - Date.parse(inv.start.utc));
  const zone = inv.start.zone;
  if (zone && zone !== "UTC" && isIana(zone)) {
    return { start: inv.start.local, timeZone: zone, duration: length };
  }
  return {
    start: inv.start.utc.replace(/Z$/, ""),
    timeZone: "Etc/UTC",
    duration: length,
  };
}

function recurrence(rule: NonNullable<Invitation["recurrence"]>): Json {
  const byDay = rule.byDay.flatMap((d) => {
    const m = /^(-?\d)?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d);
    if (!m) return [];
    return [
      {
        "@type": "NDay",
        day: DAYS[m[2]!],
        ...(m[1] ? { nthOfPeriod: Number(m[1]) } : {}),
      },
    ];
  });
  return {
    "@type": "RecurrenceRule",
    frequency: rule.freq.toLowerCase(),
    interval: rule.interval,
    ...(rule.count !== null ? { count: rule.count } : {}),
    ...(rule.until !== null
      ? { until: rule.until.replace(/Z$/, "").padEnd(19, "T00:00:00") }
      : {}),
    ...(byDay.length > 0 ? { byDay } : {}),
  };
}

function participants(inv: Invitation, userEmail: string): Json {
  const own = userEmail.trim().toLowerCase();
  const organizer = inv.organizer?.email ?? "";
  const out: Json = {};
  const add = (
    email: string,
    name: string | null,
    roles: Json,
    status: string,
  ) => {
    out[`p${Object.keys(out).length + 1}`] = {
      "@type": "Participant",
      email,
      ...(name ? { name } : {}),
      roles,
      participationStatus: status,
      sendTo: { imip: `mailto:${email}` },
    };
  };
  if (organizer) {
    add(organizer, inv.organizer?.name ?? null, { owner: true }, "accepted");
  }
  for (const a of inv.attendees) {
    if (a.email === organizer) continue;
    add(
      a.email,
      a.name,
      { attendee: true },
      a.email === own
        ? "tentative"
        : PARTSTATS.has(a.partstat)
          ? a.partstat
          : "needs-action",
    );
  }
  return out;
}

/** The event to create for a verified REQUEST: tentative, in this calendar. */
export function invitationToEvent(
  inv: Invitation,
  userEmail: string,
  calendarId: string,
): Json {
  return {
    "@type": "Event",
    uid: inv.uid,
    title: inv.summary || "(sans titre)",
    sequence: inv.sequence,
    status: "tentative",
    calendarIds: { [calendarId]: true },
    ...timing(inv),
    ...(inv.location
      ? { locations: { l1: { "@type": "Location", name: inv.location } } }
      : {}),
    ...(inv.organizer
      ? { replyTo: { imip: `mailto:${inv.organizer.email}` } }
      : {}),
    participants: participants(inv, userEmail),
    ...(inv.recurrence
      ? { recurrenceRules: [recurrence(inv.recurrence)] }
      : {}),
  };
}

/**
 * The fields a higher SEQUENCE changes: what the organizer sends again. The
 * status and the person's own answer stay as they are.
 */
export function invitationToPatch(inv: Invitation, userEmail: string): Json {
  const event = invitationToEvent(inv, userEmail, "");
  return {
    title: event.title,
    sequence: event.sequence,
    start: event.start,
    duration: event.duration,
    timeZone: event.timeZone ?? null,
    showWithoutTime: event.showWithoutTime ?? false,
    locations: event.locations ?? null,
    recurrenceRules: event.recurrenceRules ?? null,
    replyTo: event.replyTo ?? null,
  };
}

/** Lowercase address of the organizer of a stored event, or null when unknown. */
export function organizerOf(event: Json): string | null {
  const list = event.participants;
  if (typeof list === "object" && list !== null) {
    for (const p of Object.values(list as Json)) {
      const owner = p as { email?: unknown; roles?: { owner?: unknown } };
      if (owner.roles?.owner === true && typeof owner.email === "string") {
        return owner.email.trim().toLowerCase();
      }
    }
  }
  const imip = (event.replyTo as { imip?: unknown } | undefined)?.imip;
  return typeof imip === "string" && /^mailto:/i.test(imip)
    ? imip.slice(7).trim().toLowerCase()
    : null;
}
