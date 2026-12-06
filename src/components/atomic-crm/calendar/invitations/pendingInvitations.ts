import type { CalendarEvent, EventParticipant } from "../views/recurrence";
import { instantAt, parseLocal } from "../views/zonedTime";

export type PendingInvitation = {
  eventId: string;
  title: string;
  /** Instant of the first start, in ms since the epoch. */
  startMs: number;
  /** Organizer's name, else address. */
  from: string;
};

export const mailOf = (participant: EventParticipant): string =>
  (
    participant.email ??
    participant.sendTo?.imip?.replace(/^mailto:/i, "") ??
    ""
  )
    .trim()
    .toLowerCase();

/**
 * The events to which `email` is invited and has not answered yet: its own
 * participant entry waits for an answer (`needs-action`) and is not the
 * organizer. A cancelled event is no longer an invitation.
 */
export const pendingInvitations = (
  events: CalendarEvent[],
  email: string,
  zone: string,
): PendingInvitation[] => {
  const me = email.trim().toLowerCase();
  return events
    .flatMap((event): PendingInvitation[] => {
      if (event.status === "cancelled") return [];
      const entries = Object.values(event.participants ?? {});
      const mine = entries.find((p) => mailOf(p) === me);
      if (!mine || mine.roles?.owner) return [];
      if ((mine.participationStatus ?? "needs-action") !== "needs-action") {
        return [];
      }
      const owner = entries.find((p) => p.roles?.owner);
      const fields = parseLocal(event.start);
      const startMs = fields
        ? instantAt(
            fields,
            event.showWithoutTime ? "UTC" : (event.timeZone ?? zone),
          )
        : 0;
      return [
        {
          eventId: event.id,
          title: event.title ?? "",
          startMs,
          from: owner?.name?.trim() || (owner ? mailOf(owner) : ""),
        },
      ];
    })
    .sort((a, b) => a.startMs - b.startMs);
};
