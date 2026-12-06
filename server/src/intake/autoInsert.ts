// Automatic handling of the appointment proposed by one inbound mail (HUB-12,
// decision D-H5). The feed hands this module the id of a message that reached
// the Inbox; the message is read once, as the user's own account.
//
// An appointment is inserted by itself ONLY when all of these hold:
//   - the sender is exactly one address that belongs to exactly one contact
//     (`contact_addresses`);
//   - the sender is verified by the INT-1 rule: our own server reported DMARC,
//     or an aligned DKIM, as passed in its topmost Authentication-Results;
//   - the detector found exactly one appointment, in text that is not quoted
//     and not a signature, with an explicit day and an explicit hour, and no
//     hedge ("vers", "?", "peut-être");
//   - the user's switch is on.
// Every other mail that carries an appointment stores a suggestion row. The
// event is created in the user's own calendar, tentative, with the contact as
// guest and no way to reach them: no scheduling message, no mail.
//
// One row per user and message in `intake_log` (kind `suggestion`, unique),
// whatever the outcome, so a message is handled once. A dismissal written by
// the INT-7 card is never overwritten here: the row exists, the message is
// not handled again.

import { writeAudit } from "../audit.ts";
import { createEvent, listCalendars, listEvents } from "../calendar/jmap.ts";
import { normalizeAddress } from "../contacts/addresses.ts";
import type { Db } from "../db/open.ts";
import { authenticatedFor } from "../mail/render/invitationVerify.ts";
import { eventSnapshot } from "./eventSnapshot.ts";
import { topmostAuthenticationResults } from "../mail/render/invitationRoute.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";
import {
  detectFrenchAppointments,
  MAX_TEXT_CHARS,
  type AppointmentCandidate,
} from "./frenchAppointments.ts";
import type { IntakeUser, ScanDeps } from "./invitationScanner.ts";

export type AutoInsertDeps = ScanDeps & {
  /** The clock; readings before it are refused by the detector. */
  now: () => number;
};

export type DetectOutcome = {
  action: "inserted" | "suggested" | "skipped";
  reason?: string;
  eventId?: string;
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const partList = (v: unknown): Json[] =>
  Array.isArray(v) ? v.filter(isObject) : [];

/** Bytes of text body asked of Stalwart (the detector reads at most 64 KB). */
const MAX_BODY_BYTES = 64 * 1024;
const MAX_TITLE_CHARS = 200;
const DEFAULT_DURATION = "PT1H";
const MAX_DURATION_MS = 12 * 3_600_000;
const ZONE = "Europe/Paris";

const word = (alternatives: string): string =>
  `(?<![\\p{L}])(?:${alternatives})(?![\\p{L}])`;

/** An explicit day: a weekday, a relative day, a month name, "le 12" or 12/12. */
const EXPLICIT_DATE = new RegExp(
  [
    word("lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche"),
    word("demain|après-demain|aujourd'hui"),
    word(
      "janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre",
    ),
    word("le\\s+\\d{1,2}(?:er)?"),
    "(?<![\\d/])\\d{1,2}/\\d{1,2}(?![\\d/])",
  ].join("|"),
  "iu",
);

/** A question or an approximation is not a commitment: it is only suggested. */
const HEDGE = new RegExp(
  `${word(
    "vers|environ|autour de|plutôt|peut-être|éventuellement|si possible|à confirmer|serait-ce|pourrait|pourriez-vous|pourrais-je|souhaiteriez|voudriez",
  )}|\\?`,
  "iu",
);

export type PickResult =
  | { candidate: AppointmentCandidate }
  | { reason: "multiple_candidates" | "hedged" | "no_explicit_date" };

/** The one candidate fit for automatic insertion, or why there is none. */
export function pickAutoCandidate(
  candidates: readonly AppointmentCandidate[],
): PickResult {
  const candidate = candidates[0];
  if (candidates.length !== 1 || !candidate) {
    return { reason: "multiple_candidates" };
  }
  const sentence = candidate.sourceSpan.text;
  if (HEDGE.test(sentence)) return { reason: "hedged" };
  if (!EXPLICIT_DATE.test(sentence)) return { reason: "no_explicit_date" };
  return { candidate };
}

/** JSCalendar duration of a candidate: its end when sensible, else one hour. */
function durationOf(c: AppointmentCandidate): string {
  if (!c.end) return DEFAULT_DURATION;
  const ms = Date.parse(c.end) - Date.parse(c.start);
  if (!Number.isFinite(ms) || ms <= 0 || ms > MAX_DURATION_MS) {
    return DEFAULT_DURATION;
  }
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `PT${h > 0 ? `${h}H` : ""}${m > 0 ? `${m}M` : ""}`;
}

/** The subject without "Re:", "Fwd:", "TR:" prefixes; the detector's title when empty. */
function titleOf(subject: string, c: AppointmentCandidate): string {
  const cleaned = subject
    .replace(/^\s*(?:(?:re|fwd?|tr)\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE_CHARS);
  return cleaned !== "" ? cleaned : c.title;
}

/**
 * The event to create: tentative, Europe/Paris, the user as owner and the
 * contact as guest. No `sendTo`, no `replyTo`: nothing can be sent to anyone.
 */
export function appointmentEvent(input: {
  uid: string;
  subject: string;
  candidate: AppointmentCandidate;
  user: { email: string };
  guest: { email: string; name: string };
  calendarId: string;
}): Json {
  const { candidate, user, guest } = input;
  return {
    "@type": "Event",
    uid: input.uid,
    title: titleOf(input.subject, candidate),
    sequence: 0,
    status: "tentative",
    calendarIds: { [input.calendarId]: true },
    start: candidate.start.slice(0, 19),
    timeZone: ZONE,
    duration: durationOf(candidate),
    ...(candidate.place
      ? { locations: { l1: { "@type": "Location", name: candidate.place } } }
      : {}),
    participants: {
      p1: {
        "@type": "Participant",
        email: user.email,
        roles: { owner: true, attendee: true },
        participationStatus: "accepted",
      },
      p2: {
        "@type": "Participant",
        email: guest.email,
        ...(guest.name ? { name: guest.name } : {}),
        roles: { attendee: true },
        participationStatus: "needs-action",
      },
    },
  };
}

/** Epoch ms of a candidate's start, for the hub card; undefined when unreadable. */
function startOf(c: AppointmentCandidate): number | undefined {
  const ms = Date.parse(c.start);
  return Number.isFinite(ms) ? ms : undefined;
}

export function alreadyHandled(
  db: Db,
  userId: number,
  messageId: string,
): boolean {
  return (
    db
      .prepare(
        "select 1 from intake_log where user_id = ? and kind = 'suggestion' and message_id = ?",
      )
      .get(userId, messageId) !== undefined
  );
}

/** One row in `intake_log` (kind `suggestion`), plus its audit row for an insertion. */
export function recordMessage(
  db: Db,
  user: IntakeUser,
  messageId: string,
  row: {
    action: "inserted" | "suggested" | "skipped" | "failed";
    reason?: string;
    eventId?: string;
    /** Epoch ms of the detected start (suggested and inserted rows). */
    startAt?: number | undefined;
    /** Fingerprint of the inserted event (inserted rows). */
    snapshot?: string | undefined;
  },
): void {
  db.transaction(() => {
    const result = db
      .prepare(
        `insert or ignore into intake_log
           (user_id, kind, message_id, action, reason, event_id, start_at, snapshot)
         values (?, 'suggestion', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        user.id,
        messageId,
        row.action,
        row.reason ?? null,
        row.eventId ?? null,
        row.startAt ?? null,
        row.snapshot ?? null,
      );
    if (result.changes === 0 || row.action !== "inserted") return;
    writeAudit(db, {
      actor: `intake:${user.email}`,
      action: "create",
      entity: "calendar_event",
      recordId: Number(result.lastInsertRowid),
      after: {
        action: "inserted",
        messageId,
        eventId: row.eventId,
        reason: row.reason,
      },
    });
  })();
}

function autoAppointmentsOn(db: Db, userId: number): boolean {
  const row = db
    .prepare(
      `select coalesce(p.auto_appointments, 1) as enabled
       from users u left join intake_prefs p on p.user_id = u.id
       where u.id = ?`,
    )
    .get(userId) as { enabled: number } | undefined;
  return row?.enabled === 1;
}

function contactIdsOf(db: Db, address: string): number[] {
  return (
    db
      .prepare(
        "select contact_id from contact_addresses where address_norm = ?",
      )
      .all(address) as { contact_id: number }[]
  ).map((r) => r.contact_id);
}

type Message = {
  from: { email: string; name: string }[];
  subject: string;
  receivedAt: Date | null;
  text: string;
  hasCalendar: boolean;
};

const isCalendarPart = (p: Json): boolean =>
  /^(text\/calendar|application\/ics)\s*(;|$)/i.test(str(p.type)) ||
  /\.ics$/i.test(str(p.name));

/** The parts of one message this module needs; undefined when the message is gone. */
async function readMessage(
  admin: StalwartAdminClient,
  accountId: string,
  messageId: string,
): Promise<Message | undefined> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [messageId],
    properties: [
      "id",
      "from",
      "subject",
      "receivedAt",
      "textBody",
      "htmlBody",
      "attachments",
      "bodyValues",
    ],
    fetchTextBodyValues: true,
    maxBodyValueBytes: MAX_BODY_BYTES,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  const email = answer.list.find(isObject);
  if (!email) return undefined;
  const values = isObject(email.bodyValues) ? email.bodyValues : {};
  const textParts = partList(email.textBody);
  // HTML is never parsed here: a message with no text/plain part gives no text.
  const text = textParts
    .filter((p) => /^text\/plain$/i.test(str(p.type)))
    .map((p) => {
      const v = values[str(p.partId)];
      return isObject(v) && typeof v.value === "string" ? v.value : "";
    })
    .join("\n")
    .slice(0, MAX_TEXT_CHARS);
  const received =
    typeof email.receivedAt === "string" ? new Date(email.receivedAt) : null;
  return {
    from: partList(email.from).map((a) => ({
      email: str(a.email),
      name: str(a.name),
    })),
    subject: str(email.subject),
    receivedAt: received && !Number.isNaN(received.getTime()) ? received : null,
    text,
    hasCalendar: [
      ...textParts,
      ...partList(email.htmlBody),
      ...partList(email.attachments),
    ].some(isCalendarPart),
  };
}

const domainOf = (address: string): string =>
  address.slice(address.lastIndexOf("@") + 1);

/**
 * Handle one message of the user's Inbox. Returns null when it was handled
 * before or is gone. Throws when Stalwart cannot answer: the caller retries.
 */
export async function detectMessage(
  deps: AutoInsertDeps,
  user: IntakeUser,
  messageId: string,
): Promise<DetectOutcome | null> {
  const { db } = deps;
  if (alreadyHandled(db, user.id, messageId)) return null;
  const admin = deps.admin();
  const message = await readMessage(admin, user.accountId, messageId);
  if (!message) return null;

  const done = (
    action: "suggested" | "skipped",
    reason: string,
    found?: AppointmentCandidate,
  ): DetectOutcome => {
    recordMessage(db, user, messageId, {
      action,
      reason,
      startAt: found ? startOf(found) : undefined,
    });
    return { action, reason };
  };

  // Invitations are INT-3's job; counting them twice would duplicate events.
  if (message.hasCalendar) return done("skipped", "invitation");
  const senders = [
    ...new Set(message.from.map((a) => normalizeAddress(a.email))),
  ].filter((a) => a !== "");
  const sender = senders.length === 1 ? senders[0]! : "";
  if (sender === "") return done("skipped", "no_sender");
  // A copy of the user's own mail is an outgoing mail: ignored.
  if (sender === normalizeAddress(user.email)) {
    return done("skipped", "own_mail");
  }

  const now = new Date(deps.now());
  const candidates = detectFrenchAppointments(message.text, {
    referenceDate: message.receivedAt ?? now,
    now,
  });
  if (candidates.length === 0) return done("skipped", "no_candidate");

  const first = candidates[0]!;
  const contacts = contactIdsOf(db, sender);
  if (contacts.length === 0) return done("suggested", "unknown_sender", first);
  if (contacts.length > 1) {
    return done("suggested", "ambiguous_contact", first);
  }
  const pick = pickAutoCandidate(candidates);
  if ("reason" in pick) return done("suggested", pick.reason, first);

  const authenticated = authenticatedFor(
    await topmostAuthenticationResults(admin, user.accountId, messageId),
    domainOf(sender),
    deps.authservId,
  );
  if (authenticated !== true) {
    return done("suggested", "unverified", pick.candidate);
  }
  if (!autoAppointmentsOn(db, user.id)) {
    return done("suggested", "switch_off", pick.candidate);
  }

  const calendars = await listCalendars(admin, user.accountId);
  const calendar = calendars.find((c) => c.isDefault === true) ?? calendars[0];
  if (!calendar) throw new Error("no calendar");
  // Deterministic uid: a retry after a crash finds the event instead of adding a second.
  const uid = `appointment-${messageId}@intake.invalid`;
  const existing = (
    await listEvents(admin, user.accountId, { uid, position: 0, limit: 20 })
  ).events.find((e) => e.uid === uid);
  const event =
    existing ??
    (await createEvent(
      admin,
      user.accountId,
      appointmentEvent({
        uid,
        subject: message.subject,
        candidate: pick.candidate,
        user,
        guest: {
          email: sender,
          name:
            message.from.find((a) => normalizeAddress(a.email) === sender)
              ?.name ?? "",
        },
        calendarId: calendar.id,
      }),
    ));
  // An adopted event (its row was lost) may already carry the user's edits:
  // it is kept, never undoable, and gets no fresh fingerprint to bless it.
  const reason = existing ? "kept" : "auto";
  recordMessage(db, user, messageId, {
    action: "inserted",
    reason,
    eventId: event.id,
    startAt: startOf(pick.candidate),
    snapshot: existing ? undefined : eventSnapshot(event),
  });
  return { action: "inserted", reason, eventId: event.id };
}
