import type { MailInvitation } from "../../mail/reader/cards/invitationApi";

/** The day and hour of an appointment, for the card text and its accessible name. */
export const formatWhen = (ts: number, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(ts));

/** The same for an invitation, in the zone the organizer chose (all-day: the date only). */
export const formatInvitationWhen = (
  invitation: MailInvitation,
  locale: string,
): string =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    ...(invitation.allDay ? {} : { timeStyle: "short" }),
    timeZone: invitation.allDay ? "UTC" : (invitation.start.zone ?? undefined),
  }).format(new Date(invitation.start.utc));

export type AppointmentState = "tentative" | "confirmed" | "past";

/** Past once it ended; else tentative when the calendar says so, else confirmed. */
export const appointmentState = (
  end: number,
  status: unknown,
  now: number,
): AppointmentState =>
  end < now ? "past" : status === "tentative" ? "tentative" : "confirmed";

/** The day and hour of an appointment found in a mail text: read in Europe/Paris, as INT-7 shows it. */
export const formatParisWhen = (ts: number, locale: string): string =>
  new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(new Date(ts));

/** A mail subject without its « Re: », « Fwd: » and « TR: » prefixes. */
export const cleanSubject = (subject: string): string =>
  subject
    .replace(/^\s*(?:(?:re|fwd?|tr)\s*:\s*)+/i, "")
    .replace(/\s+/g, " ")
    .trim();
