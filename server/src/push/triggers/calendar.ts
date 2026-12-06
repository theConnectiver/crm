// Calendar push triggers (PUSH-5, PRD 14, N3): an invitation when the user is
// an attendee (not the organizer) of an event they have not been told about,
// and a reminder at start minus 10 minutes. Events come from
// CalendarEvent/query + get through the injected reader (no /changes, spike
// PUSH). `push_sent` is the idempotency ledger: a key is recorded before the
// send and released when nothing was delivered, so a restart never repeats a
// notification and a failed one is retried on the next pass.

import type { CalendarEvent } from "../../calendar/jmap.ts";
import type { PushPayload } from "../sender.ts";
import {
  claim,
  clip,
  eligibleUsers,
  hasKey,
  release,
  type EligibleUser,
} from "./shared.ts";
import { PARIS, zonedClock, zonedDay, zonedToUtc } from "./time.ts";
import type { CalendarTriggerDeps, PushTrigger } from "./types.ts";

export const REMINDER_LEAD_MS = 10 * 60_000;
export const INVITATION_INTERVAL_MS = 60_000;
export const REMINDER_INTERVAL_MS = 60_000;
const INVITATION_HORIZON_MS = 60 * 86_400_000;
const CALENDAR_URL = "/calendar";

/** Deep link to one event: its day (Paris for instants, as written for all-day) plus its id. */
export function eventUrl(event: CalendarEvent): string {
  if (typeof event.id !== "string" || !event.id) return CALENDAR_URL;
  const start = eventStart(event);
  const day = start
    ? zonedDay(start, PARIS)
    : typeof event.start === "string"
      ? event.start.slice(0, 10)
      : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return CALENDAR_URL;
  return `${CALENDAR_URL}?date=${day}&event=${encodeURIComponent(event.id)}`;
}

type Participant = {
  email?: unknown;
  name?: unknown;
  roles?: Record<string, unknown>;
};

const participantsOf = (event: CalendarEvent): Participant[] => {
  const p = event.participants;
  return p && typeof p === "object"
    ? (Object.values(p) as Participant[]).filter(
        (x) => x && typeof x === "object",
      )
    : [];
};
const hasRole = (p: Participant, role: string) => p.roles?.[role] === true;
const emailOf = (p: Participant) =>
  typeof p.email === "string" ? p.email.trim().toLowerCase() : "";

/** The organizer's display name or address, when known. */
const organizerLabel = (event: CalendarEvent): string | undefined => {
  const owner = participantsOf(event).find((p) => hasRole(p, "owner"));
  if (!owner) return undefined;
  return typeof owner.name === "string" && owner.name.trim()
    ? owner.name.trim()
    : emailOf(owner) || undefined;
};

/** True when the user is an attendee of the event and not its organizer. */
export function isInvitedAttendee(
  event: CalendarEvent,
  email: string,
): boolean {
  const me = email.trim().toLowerCase();
  const mine = participantsOf(event).find((p) => emailOf(p) === me);
  return !!mine && hasRole(mine, "attendee") && !hasRole(mine, "owner");
}

const isCancelled = (event: CalendarEvent) => event.status === "cancelled";
const titleOf = (event: CalendarEvent) =>
  typeof event.title === "string" && event.title.trim()
    ? event.title.trim()
    : "Sans titre";

/** Event start as an instant; undefined for all-day or unreadable events. */
export function eventStart(event: CalendarEvent): Date | undefined {
  if (event.showWithoutTime === true || typeof event.start !== "string")
    return undefined;
  const zone = typeof event.timeZone === "string" ? event.timeZone : PARIS;
  return zonedToUtc(event.start, zone);
}

async function deliver(
  deps: CalendarTriggerDeps,
  user: EligibleUser,
  key: string,
  now: Date,
  payload: PushPayload,
  opts: Parameters<CalendarTriggerDeps["sender"]["sendToUser"]>[2],
): Promise<void> {
  if (!claim(deps.db, user.id, key, now)) return;
  let sent = 0;
  try {
    sent = (await deps.sender.sendToUser(user.id, payload, opts)).sent;
  } finally {
    if (sent === 0) release(deps.db, user.id, key);
  }
}

export function createInvitationTrigger(
  deps: CalendarTriggerDeps,
): PushTrigger {
  const { db, calendar, log } = deps;
  return {
    name: "calendar-invitation",
    intervalMs: INVITATION_INTERVAL_MS,
    async run(now) {
      for (const user of eligibleUsers(db, "invitation")) {
        try {
          const events = await calendar.listEvents(user.stalwartAccountId, {
            after: now.toISOString(),
            before: new Date(
              now.getTime() + INVITATION_HORIZON_MS,
            ).toISOString(),
          });
          const fresh = events.filter(
            (e) =>
              isInvitedAttendee(e, user.email) &&
              !isCancelled(e) &&
              !hasKey(db, user.id, `invitation:${e.id}`),
          );
          // First pass for this user: events already on the calendar are
          // recorded silently, only later arrivals notify.
          const known = db
            .prepare(
              "select 1 from push_cursors where user_id = ? and kind = 'invitation'",
            )
            .get(user.id);
          if (!known) {
            for (const e of fresh)
              claim(db, user.id, `invitation:${e.id}`, now);
            db.prepare(
              "insert into push_cursors (user_id, kind, state, updated_at) values (?, 'invitation', 'seeded', ?)",
            ).run(user.id, now.toISOString());
            continue;
          }
          for (const e of fresh) {
            const who = organizerLabel(e);
            await deliver(
              deps,
              user,
              `invitation:${e.id}`,
              now,
              {
                title: "Nouvelle invitation",
                body: clip(
                  who
                    ? `${who} vous invite : ${titleOf(e)}`
                    : `Invitation : ${titleOf(e)}`,
                  200,
                ),
                url: eventUrl(e),
                tag: `invitation-${e.id}`.slice(0, 64),
              },
              { ttl: 86_400, topic: `inv${e.id}` },
            );
          }
        } catch (error) {
          log?.warn(
            `push: invitation check failed for user ${user.id}: ${(error as Error).message}`,
          );
        }
      }
    },
  };
}

export function createReminderTrigger(deps: CalendarTriggerDeps): PushTrigger {
  const { db, calendar, log } = deps;
  return {
    name: "calendar-reminder",
    intervalMs: REMINDER_INTERVAL_MS,
    async run(now) {
      const horizon = new Date(
        now.getTime() + REMINDER_LEAD_MS + REMINDER_INTERVAL_MS,
      );
      for (const user of eligibleUsers(db, "reminder")) {
        try {
          const events = await calendar.listEvents(user.stalwartAccountId, {
            after: now.toISOString(),
            before: horizon.toISOString(),
          });
          for (const e of events) {
            const start = eventStart(e);
            if (!start || isCancelled(e)) continue;
            const untilStart = start.getTime() - now.getTime();
            if (untilStart <= 0 || untilStart > REMINDER_LEAD_MS) continue;
            await deliver(
              deps,
              user,
              `reminder:${e.id}:${start.toISOString()}`,
              now,
              {
                title: "Rappel",
                body: clip(
                  `${titleOf(e)} commence à ${zonedClock(start, PARIS).replace(":", " h ")}`,
                  200,
                ),
                url: eventUrl(e),
                tag: `reminder-${e.id}`.slice(0, 64),
              },
              { ttl: 900, urgency: "high", topic: `rem${e.id}` },
            );
          }
        } catch (error) {
          log?.warn(
            `push: reminder check failed for user ${user.id}: ${(error as Error).message}`,
          );
        }
      }
    },
  };
}
