// CAL-2: public booking. A visitor sees only free slots (derived from the
// owner's free/busy, never event titles or attendees) and books one; the
// event is created through the appointments CalDAV path. Slots are weekdays,
// 09:00-18:00 wall time in the booking zone, in steps of the link's duration.

import type { BookingLink } from "../auth/booking-tokens.ts";
import { HttpError } from "../errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { createAppointments, type AppointmentSink } from "./appointments.ts";
import {
  DEFAULT_ZONE,
  readBusy,
  wallToUtc,
  type BusySlot,
} from "./freebusy.ts";
import type { Db } from "../db/open.ts";

export type Slot = { start: string; end: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const HORIZON_DAYS = 14;
const MIN_LEAD_MS = HOUR;
const OPENING_HOUR = 9;
const CLOSING_HOUR = 18;

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: DEFAULT_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Every bookable slot in the horizon, before removing the busy ones. */
export function candidateSlots(nowMs: number, durationMinutes: number): Slot[] {
  const [y, m, d] = dayFormat
    .format(nowMs)
    .split("-")
    .map((part) => Number(part)) as [number, number, number];
  const out: Slot[] = [];
  for (let day = 0; day <= HORIZON_DAYS; day++) {
    const wallDay = Date.UTC(y, m - 1, d + day);
    const weekday = new Date(wallDay).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const closing = wallDay + CLOSING_HOUR * HOUR;
    for (
      let wall = wallDay + OPENING_HOUR * HOUR;
      wall + durationMinutes * MINUTE <= closing;
      wall += durationMinutes * MINUTE
    ) {
      const start = wallToUtc(wall, DEFAULT_ZONE);
      if (start < nowMs + MIN_LEAD_MS) continue;
      out.push({
        start: new Date(start).toISOString(),
        end: new Date(start + durationMinutes * MINUTE).toISOString(),
      });
    }
  }
  return out;
}

export function freeSlots(candidates: Slot[], busy: BusySlot[]): Slot[] {
  const taken = busy.map((b) => [Date.parse(b.start), Date.parse(b.end)]);
  return candidates.filter((slot) => {
    const s = Date.parse(slot.start);
    const e = Date.parse(slot.end);
    return !taken.some(([bs, be]) => s < be! && e > bs!);
  });
}

// One booking at a time per account: the read of free/busy and the write of
// the event must not interleave, or two visitors could take the same slot.
const locks = new Map<string, Promise<unknown>>();
function serialized<T>(key: string, work: () => Promise<T>): Promise<T> {
  const run = (locks.get(key) ?? Promise.resolve()).then(work, work);
  const tail = run.catch(() => undefined);
  locks.set(key, tail);
  void tail.then(() => locks.get(key) === tail && locks.delete(key));
  return run;
}

export function createBooking(deps: {
  db: Db;
  admin: StalwartAdminClient;
  now: () => number;
  sink?: AppointmentSink;
}) {
  const { db, admin, now, sink } = deps;

  async function free(link: BookingLink): Promise<Slot[]> {
    const candidates = candidateSlots(now(), link.durationMinutes);
    if (candidates.length === 0) return [];
    const busy = await readBusy(
      admin,
      link.accountId,
      {
        from: candidates[0]!.start,
        to: candidates[candidates.length - 1]!.end,
      },
      DEFAULT_ZONE,
    );
    return freeSlots(candidates, busy);
  }

  return {
    free,

    async book(
      link: BookingLink,
      visitor: { start: string; name: string; email: string },
    ): Promise<Slot> {
      return serialized(link.accountId, async () => {
        const wanted = new Date(visitor.start).toISOString();
        const offered = candidateSlots(now(), link.durationMinutes).find(
          (s) => s.start === wanted,
        );
        if (!offered) {
          throw new HttpError(422, "This is not a bookable time.");
        }
        if (!(await free(link)).some((s) => s.start === offered.start)) {
          throw new HttpError(409, "This slot is no longer available.");
        }
        await createAppointments(db, admin, sink).create(
          link.accountId,
          {
            title: `${link.title} - ${visitor.name}`,
            start: offered.start,
            end: offered.end,
            // The visitor's email is unverified: never an attendee, or the
            // mail server could send invitations to arbitrary addresses.
            description: `Booked through the public link by ${visitor.name} <${visitor.email}>`,
            participants: [],
          },
          {},
        );
        return offered;
      });
    },
  };
}
