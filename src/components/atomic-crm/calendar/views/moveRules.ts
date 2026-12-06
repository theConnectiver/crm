import { mailOf } from "../invitations/pendingInvitations";
import { daysOf } from "./layout";
import type { CalendarEvent, Occurrence } from "./recurrence";

/**
 * True when dragging this occurrence may rewrite its event: a timed one-off
 * event inside one day, made by the CRM (it has a `uid`), not cancelled, and
 * owned by the account. An event whose organizer is another address, or in
 * which the account is only invited, is not the account's to move; an event
 * with no participants (nobody invited yet) is.
 */
export const isMovable = (
  event: CalendarEvent | undefined,
  occ: Occurrence,
  accountEmail: string,
  zone: string,
): boolean => {
  if (!event?.uid || occ.allDay || event.showWithoutTime) return false;
  if (event.status === "cancelled" || occ.status === "cancelled") return false;
  if ((event.recurrenceRules?.length ?? 0) > 0) return false;
  if (Object.keys(event.recurrenceOverrides ?? {}).length > 0) return false;
  const me = accountEmail.trim().toLowerCase();
  const participants = Object.values(event.participants ?? {});
  const mine = participants.find(
    (participant) => me !== "" && mailOf(participant) === me,
  );
  if (mine && !mine.roles?.owner) return false;
  const organizer = participants.find(
    (participant) => participant.roles?.owner,
  );
  if (organizer && mailOf(organizer) !== me) return false;
  return daysOf(occ, zone).length === 1;
};
