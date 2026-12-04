// Calendar reads and writes over JMAP Calendars, for one Stalwart account.
// Every call goes through a client bound to an authorized Actor
// (`stalwartAs(actor)`); the account is named in each call, the administration
// key never leaves the Stalwart client. Writes store the event only: JMAP
// `CalendarEvent/set` sends no invitation on Stalwart 1.2.1 (spike V1,
// section B(b)); appointments with participants belong to CA4.

import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { parseSetFailures } from "../stalwart/client.ts";
import { JmapProtocolError, JmapSetError } from "../stalwart/errors.ts";

type Json = Record<string, unknown>;

/** A JSCalendar event as Stalwart returns it, plus `id` and `calendarIds`. */
export type CalendarEvent = Json & { id: string };
/** A calendar: `id`, `name`, `color`, `isVisible`, `isSubscribed`, rights, ... */
export type Calendar = Json & { id: string };

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function objects(answer: Json, what: string): Json[] {
  const list = answer.list;
  if (!Array.isArray(list) || list.some((o) => !isObject(o))) {
    throw new JmapProtocolError(`Invalid JMAP answer: ${what} list`);
  }
  return list as Json[];
}

const withId = (items: Json[], what: string): (Json & { id: string })[] => {
  for (const item of items) {
    if (typeof item.id !== "string") {
      throw new JmapProtocolError(`Invalid JMAP answer: ${what} without id`);
    }
  }
  return items as (Json & { id: string })[];
};

/** Throw `JmapSetError` if the `/set` answer holds any failure. */
function throwOnFailures(answer: Json): void {
  const failures = [
    ...Object.values(parseSetFailures(answer.notCreated)),
    ...Object.values(parseSetFailures(answer.notUpdated)),
    ...Object.values(parseSetFailures(answer.notDestroyed)),
  ];
  if (failures.length > 0) throw new JmapSetError(failures);
}

export async function listCalendars(
  admin: StalwartAdminClient,
  accountId: string,
): Promise<Calendar[]> {
  const answer = await admin.calendars("Calendar/get", {
    accountId,
    ids: null,
  });
  return withId(objects(answer, "Calendar"), "Calendar");
}

/** True when the calendar exists in this account (`Calendar/get` on it). */
export async function calendarExists(
  admin: StalwartAdminClient,
  accountId: string,
  calendarId: string,
): Promise<boolean> {
  const answer = await admin.calendars("Calendar/get", {
    accountId,
    ids: [calendarId],
  });
  return withId(objects(answer, "Calendar"), "Calendar").some(
    (c) => c.id === calendarId,
  );
}

export type EventQuery = {
  calendarId?: string;
  /** UTC date-time: events that end after it. */
  after?: string;
  /** UTC date-time: events that start before it. */
  before?: string;
  /** Only the events with this iCalendar UID (`filter.uid`). */
  uid?: string;
  position: number;
  limit: number;
};

export async function listEvents(
  admin: StalwartAdminClient,
  accountId: string,
  query: EventQuery,
): Promise<{ events: CalendarEvent[]; total: number; position: number }> {
  const filter: Json = {};
  if (query.calendarId !== undefined) filter.inCalendars = [query.calendarId];
  if (query.after !== undefined) filter.after = query.after;
  if (query.before !== undefined) filter.before = query.before;
  if (query.uid !== undefined) filter.uid = query.uid;
  const found = await admin.calendars("CalendarEvent/query", {
    accountId,
    ...(Object.keys(filter).length > 0 ? { filter } : {}),
    sort: [{ property: "start", isAscending: true }],
    position: query.position,
    limit: query.limit,
    calculateTotal: true,
  });
  const ids = found.ids;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) {
    throw new JmapProtocolError("Invalid JMAP answer: ids");
  }
  const events =
    ids.length === 0 ? [] : await getEvents(admin, accountId, ids as string[]);
  return {
    events,
    total: typeof found.total === "number" ? found.total : events.length,
    position: typeof found.position === "number" ? found.position : 0,
  };
}

async function getEvents(
  admin: StalwartAdminClient,
  accountId: string,
  ids: string[],
): Promise<CalendarEvent[]> {
  const answer = await admin.calendars("CalendarEvent/get", { accountId, ids });
  const byId = new Map(
    withId(objects(answer, "CalendarEvent"), "CalendarEvent").map((e) => [
      e.id,
      e,
    ]),
  );
  // Keep the query order; an event deleted since the query is left out.
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** One event, or undefined when it does not exist in this account. */
export async function getEvent(
  admin: StalwartAdminClient,
  accountId: string,
  id: string,
): Promise<CalendarEvent | undefined> {
  return (await getEvents(admin, accountId, [id]))[0];
}

export async function createEvent(
  admin: StalwartAdminClient,
  accountId: string,
  event: Json,
): Promise<CalendarEvent> {
  const answer = await admin.calendars("CalendarEvent/set", {
    accountId,
    create: { new: event },
  });
  throwOnFailures(answer);
  const created = isObject(answer.created) ? answer.created.new : undefined;
  if (!isObject(created) || typeof created.id !== "string") {
    throw new JmapProtocolError("Invalid JMAP answer: created event");
  }
  return (
    (await getEvent(admin, accountId, created.id)) ?? withId([created], "")[0]!
  );
}

/** Apply a JMAP patch; undefined when the event does not exist. */
export async function updateEvent(
  admin: StalwartAdminClient,
  accountId: string,
  id: string,
  patch: Json,
  options: { sendSchedulingMessages?: boolean } = {},
): Promise<CalendarEvent | undefined> {
  try {
    throwOnFailures(
      await admin.calendars("CalendarEvent/set", {
        accountId,
        update: { [id]: patch },
        // Stalwart 1.2.1 sends the iMIP REPLY of an attendee only on request
        // (spike INT-0, section 2).
        ...(options.sendSchedulingMessages
          ? { sendSchedulingMessages: true }
          : {}),
      }),
    );
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
  return getEvent(admin, accountId, id);
}

/** True when the event existed and is gone. */
export async function deleteEvent(
  admin: StalwartAdminClient,
  accountId: string,
  id: string,
): Promise<boolean> {
  try {
    throwOnFailures(
      await admin.calendars("CalendarEvent/set", {
        accountId,
        destroy: [id],
      }),
    );
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

const isNotFound = (error: unknown): boolean =>
  error instanceof JmapSetError &&
  error.failures.length > 0 &&
  error.failures.every((f) => f.kind === "not_found");
