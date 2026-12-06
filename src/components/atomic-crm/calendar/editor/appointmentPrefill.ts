import type { AppointmentInput } from "./appointmentsApi";

const ONE_HOUR_MS = 3_600_000;
const MAX_PARTICIPANTS = 50;
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

type Address = { name: string | null; email: string };

/** The part of a detected appointment the form needs (see `SuggestedAppointment`). */
export type PrefillCandidate = {
  start: string;
  end?: string;
  title: string;
  place?: string;
};

/** The part of the open message the form needs (see `MessageContent`). */
export type PrefillMessage = {
  subject: string;
  from: Address[];
  to: Address[];
  cc: Address[];
};

const utc = (ms: number): string =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * What the server takes to create the appointment suggested by a mail: the
 * detected title (else the subject, else `fallbackTitle`), start and end in UTC
 * (one hour when the text gives no end), the detected place, and the people of
 * the thread (sender, recipients, copies) once each. The organizer is the
 * current user: the server drops that address and duplicates itself.
 */
export function appointmentPrefill(
  candidate: PrefillCandidate,
  message: PrefillMessage,
  fallbackTitle: string,
): AppointmentInput {
  const start = Date.parse(candidate.start);
  const given = candidate.end ? Date.parse(candidate.end) : Number.NaN;
  const end =
    Number.isNaN(given) || given <= start ? start + ONE_HOUR_MS : given;
  const seen = new Set<string>();
  const participants: { email: string; name: string | null }[] = [];
  for (const a of [...message.from, ...message.to, ...message.cc]) {
    const key = a.email.trim().toLowerCase();
    if (!EMAIL.test(key) || seen.has(key)) continue;
    seen.add(key);
    participants.push({ email: key, name: a.name?.trim() || null });
  }
  return {
    title: candidate.title.trim() || message.subject.trim() || fallbackTitle,
    start: utc(start),
    end: utc(end),
    location: candidate.place?.trim() || null,
    participants: participants.slice(0, MAX_PARTICIPANTS),
  };
}
