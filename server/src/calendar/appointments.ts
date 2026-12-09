// Appointments (CA4, ADR-013). The event is written by CalDAV `PUT` into the
// organizer's calendar with the administration key: Stalwart then invites the
// participants hosted on the server (spike V1, B(b)). JMAP `CalendarEvent/set`
// sends nothing, so it is not used here.
//
// The CRM keeps only a link (event uid, contact, deal, organizer account) in
// `appointments`; the event itself stays in Stalwart and is read back from it.
//
// Participants outside the server: the CRM sends iMIP only through `imip.ts`,
// after the owner approves a held send (CAL-3). Whether Stalwart also mails
// them after the `PUT` is the open gap documented in docs/OPERATIONS.md.

import { randomUUID } from "node:crypto";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { isUnsafeDavPath } from "../stalwart/admin/client.ts";
import { JmapHttpError, JmapTimeoutError } from "../stalwart/errors.ts";
import { listCalendars } from "./jmap.ts";
import {
  buildIcs,
  isDateOnly,
  isIanaZone,
  isUtcInstant,
  parseIcs,
  type IcsAttendee,
  type IcsEvent,
  type IcsStatus,
  type PartStat,
} from "./ics.ts";

export type Participant = { email: string; name?: string | null };

export type AppointmentInput = {
  title: string;
  start: string;
  end: string;
  location?: string | null;
  description?: string | null;
  participants: Participant[];
  /** All-day: start and end are `YYYY-MM-DD`, the end is exclusive. */
  allDay?: boolean;
  /** JMAP id of a calendar the organizer owns; absent means the default one. */
  calendarId?: string;
  /** IANA zone of the wall time; null for plain UTC. Ignored (null) when all-day. */
  timeZone?: string | null;
};

export type AppointmentView = {
  uid: string;
  accountId: string;
  contactId: number | null;
  dealId: number | null;
  title: string;
  /** UTC instants, or `YYYY-MM-DD` dates (end exclusive) when `allDay`. */
  start: string;
  end: string;
  allDay: boolean;
  /** The calendar chosen at creation; null when the default one was used. */
  calendarId: string | null;
  timeZone: string | null;
  location: string | null;
  description: string | null;
  status: IcsStatus;
  organizer: string;
  participants: {
    email: string;
    name: string | null;
    status: PartStat;
    /** The address belongs to a CRM user (an account on this server). */
    internal: boolean;
  }[];
};

type Link = {
  uid: string;
  organizerAccountId: string;
  contactId: number | null;
  dealId: number | null;
  calendarId: string | null;
  resourceHref: string;
};

const ICS_HEADERS = { "content-type": "text/calendar; charset=utf-8" };
const homeOf = (email: string) => `/dav/cal/${encodeURIComponent(email)}/`;

function dedupe(
  participants: Participant[],
  organizerEmail: string,
): IcsAttendee[] {
  const seen = new Set<string>([organizerEmail]);
  const out: IcsAttendee[] = [];
  for (const p of participants) {
    const email = p.email.trim().toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name: p.name?.trim() || null, status: "needs-action" });
  }
  return out;
}

type Collection = { href: string; name: string | null };

const xmlText = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** The calendar collections in the organizer's home, with their display names. */
async function listCollections(
  admin: StalwartAdminClient,
  email: string,
): Promise<Collection[]> {
  const home = homeOf(email);
  const listing = await admin.dav({
    method: "PROPFIND",
    path: home,
    headers: { depth: "1", "content-type": "application/xml" },
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:displayname/></d:prop></d:propfind>',
  });
  if (listing.status !== 207) return [];
  const out: Collection[] = [];
  for (const block of listing.text.matchAll(
    /<[A-Za-z0-9:]*response>([\s\S]*?)<\/[A-Za-z0-9:]*response>/g,
  )) {
    const href = /<[A-Za-z0-9:]*href>([^<]+)</.exec(block[1]!)?.[1];
    if (
      !href ||
      !href.startsWith(home) ||
      href === home ||
      !href.endsWith("/") ||
      isUnsafeDavPath(href)
    ) {
      continue;
    }
    const name = /<[A-Za-z0-9:]*displayname>([^<]*)</.exec(block[1]!)?.[1];
    out.push({ href, name: name === undefined ? null : xmlText(name) });
  }
  return out;
}

/** The calendar collection of the organizer: `default` when listed, else the first one. */
async function findCollection(
  admin: StalwartAdminClient,
  email: string,
): Promise<string> {
  const collections = await listCollections(admin, email);
  const chosen =
    collections.find((c) => c.href.endsWith("/default/")) ?? collections[0];
  return chosen ? chosen.href : `${homeOf(email)}default/`;
}

const unavailable = (what: string, status: number) =>
  new HttpError(502, `The calendar refused the ${what} (HTTP ${status}).`);

/** Told after each saved change, so the event index follows at once (HUB-5). */
export type AppointmentSink = {
  record(accountId: string, view: AppointmentView): void;
};

export function createAppointments(
  db: Db,
  admin: StalwartAdminClient,
  sink?: AppointmentSink,
) {
  const userEmails = () =>
    new Set(
      (db.prepare("select email from users").all() as { email: string }[]).map(
        (u) => u.email.toLowerCase(),
      ),
    );

  const organizerEmail = (accountId: string): string => {
    const row = db
      .prepare("select email from users where stalwart_account_id = ?")
      .get(accountId) as { email: string } | undefined;
    if (!row) throw new HttpError(404, "Account not found.");
    return row.email.toLowerCase();
  };

  const linkOf = (accountId: string, uid: string): Link => {
    const row = db
      .prepare(
        `select uid, organizer_account_id as organizerAccountId,
                contact_id as contactId, deal_id as dealId,
                calendar_id as calendarId,
                resource_href as resourceHref
         from appointments where uid = ? and organizer_account_id = ?`,
      )
      .get(uid, accountId) as Link | undefined;
    if (!row) throw new HttpError(404, "Appointment not found.");
    return row;
  };

  const view = (
    link: Link,
    event: IcsEvent,
    internal: Set<string>,
  ): AppointmentView => ({
    uid: link.uid,
    accountId: link.organizerAccountId,
    contactId: link.contactId,
    dealId: link.dealId,
    title: event.title,
    start: event.start,
    end: event.end,
    allDay: event.allDay,
    calendarId: link.calendarId,
    timeZone: event.timeZone,
    location: event.location,
    description: event.description,
    status: event.status,
    organizer: event.organizer.email,
    participants: event.attendees.map((a) => ({
      ...a,
      internal: internal.has(a.email),
    })),
  });

  // The stored href must still lie in the organizer's own calendar home:
  // a row edited to point at another account is never fetched or written.
  const hrefAllowed = (link: Link): boolean =>
    link.resourceHref.startsWith(
      homeOf(organizerEmail(link.organizerAccountId)),
    ) && !isUnsafeDavPath(link.resourceHref);

  async function read(link: Link): Promise<{
    event: IcsEvent;
    etag: string | null;
  } | null> {
    if (!hrefAllowed(link)) return null;
    const res = await admin.dav({ method: "GET", path: link.resourceHref });
    if (res.status === 404) return null;
    if (res.status !== 200) throw unavailable("read", res.status);
    const event = parseIcs(res.text);
    if (!event) throw new HttpError(502, "The calendar event is unreadable.");
    return { event, etag: res.etag };
  }

  async function write(
    link: Link,
    event: IcsEvent,
    condition: Record<string, string>,
    what: string,
  ): Promise<void> {
    if (!hrefAllowed(link)) throw new HttpError(404, "Appointment not found.");
    const res = await admin.dav({
      method: "PUT",
      path: link.resourceHref,
      headers: { ...ICS_HEADERS, ...condition },
      body: buildIcs(event),
    });
    if (res.status === 412) {
      throw new HttpError(409, "The appointment changed meanwhile. Try again.");
    }
    if (res.status < 200 || res.status > 299)
      throw unavailable(what, res.status);
  }

  const requireExists = (table: "contact_refs" | "deals", id: number) => {
    if (!db.prepare(`select 1 from ${table} where id = ?`).get(id)) {
      throw new HttpError(
        422,
        table === "deals" ? "Deal not found." : "Contact not found.",
      );
    }
  };

  const NOT_OWN = "This calendar does not belong to the account.";

  /** The calendar must be one of the account's own (Calendar/get): never another user's. */
  async function requireOwnCalendar(accountId: string, calendarId: string) {
    const found = (await listCalendars(admin, accountId)).find(
      (c) => c.id === calendarId,
    );
    if (!found) throw new HttpError(422, NOT_OWN);
    return found;
  }

  /** The DAV collection of an owned calendar: by path segment, else by display name, else the default one. */
  async function collectionFor(
    accountId: string,
    email: string,
    calendarId: string,
  ): Promise<string> {
    const calendar = await requireOwnCalendar(accountId, calendarId);
    const collections = await listCollections(admin, email);
    const bySegment = collections.find(
      (c) => c.href.split("/").filter(Boolean).pop() === calendarId,
    );
    if (bySegment) return bySegment.href;
    const named = collections.filter(
      (c) => typeof calendar.name === "string" && c.name === calendar.name,
    );
    if (named.length === 1) return named[0]!.href;
    if (calendar.isDefault === true) return findCollection(admin, email);
    throw new HttpError(422, "This calendar cannot be written to.");
  }

  /** Dates for an all-day event, UTC instants otherwise; the zone must be known. */
  function requireTimes(
    allDay: boolean,
    start: string,
    end: string,
    timeZone: string | null,
  ): void {
    const ok = allDay
      ? isDateOnly(start) && isDateOnly(end)
      : isUtcInstant(start) && isUtcInstant(end);
    if (!ok) {
      throw new HttpError(
        422,
        allDay
          ? "An all-day event needs YYYY-MM-DD dates."
          : "A timed event needs UTC date-times.",
      );
    }
    if (timeZone !== null && !isIanaZone(timeZone)) {
      throw new HttpError(422, "Unknown time zone.");
    }
  }

  return {
    async create(
      accountId: string,
      input: AppointmentInput,
      links: { contactId?: number | null; dealId?: number | null },
    ): Promise<AppointmentView> {
      const email = organizerEmail(accountId);
      const contactId = links.contactId ?? null;
      const dealId = links.dealId ?? null;
      if (contactId !== null) requireExists("contact_refs", contactId);
      if (dealId !== null) requireExists("deals", dealId);
      const uid = `${randomUUID()}@crm`;
      const allDay = input.allDay ?? false;
      const timeZone = allDay ? null : (input.timeZone ?? null);
      requireTimes(allDay, input.start, input.end, timeZone);
      const calendarId = input.calendarId ?? null;
      const collection =
        calendarId === null
          ? await findCollection(admin, email)
          : await collectionFor(accountId, email, calendarId);
      const link: Link = {
        uid,
        organizerAccountId: accountId,
        contactId,
        dealId,
        calendarId,
        resourceHref: `${collection}${uid}.ics`,
      };
      const event: IcsEvent = {
        uid,
        title: input.title,
        start: input.start,
        end: input.end,
        allDay,
        timeZone,
        location: input.location ?? null,
        description: input.description ?? null,
        status: "confirmed",
        sequence: 0,
        organizer: { email, name: null },
        attendees: dedupe(input.participants, email),
      };
      // The link first: a failed save of it must not leave an event that
      // already invited people. A refusal from Stalwart removes it again; an
      // answer that never came (timeout) keeps it, since the event may exist.
      db.prepare(
        `insert into appointments
           (uid, organizer_account_id, contact_id, deal_id, resource_href, calendar_id)
         values (?, ?, ?, ?, ?, ?)`,
      ).run(uid, accountId, contactId, dealId, link.resourceHref, calendarId);
      try {
        await write(link, event, { "if-none-match": "*" }, "appointment");
      } catch (error) {
        // Kept only when the event may exist: a timeout or a 5xx answer.
        if (
          !(error instanceof JmapTimeoutError) &&
          !(error instanceof JmapHttpError)
        ) {
          db.prepare("delete from appointments where uid = ?").run(uid);
        }
        throw error;
      }
      const created = view(link, event, userEmails());
      sink?.record(accountId, created);
      return created;
    },

    /** The stored event itself (sequence included), for the iMIP send. */
    async event(accountId: string, uid: string): Promise<IcsEvent> {
      const found = await read(linkOf(accountId, uid));
      if (!found)
        throw new HttpError(404, "The event is no longer in the calendar.");
      return found.event;
    },

    async get(accountId: string, uid: string): Promise<AppointmentView> {
      const link = linkOf(accountId, uid);
      const found = await read(link);
      if (!found)
        throw new HttpError(404, "The event is no longer in the calendar.");
      return view(link, found.event, userEmails());
    },

    /** Appointments of the account linked to a contact or a deal, soonest first. */
    async list(
      accountId: string,
      filter: { contactId?: number; dealId?: number },
    ): Promise<AppointmentView[]> {
      const where = ["organizer_account_id = ?"];
      const args: (string | number)[] = [accountId];
      if (filter.contactId !== undefined) {
        where.push("contact_id = ?");
        args.push(filter.contactId);
      }
      if (filter.dealId !== undefined) {
        where.push("deal_id = ?");
        args.push(filter.dealId);
      }
      const links = db
        .prepare(
          `select uid, organizer_account_id as organizerAccountId,
                  contact_id as contactId, deal_id as dealId,
                  calendar_id as calendarId,
                  resource_href as resourceHref
           from appointments where ${where.join(" and ")}
           order by created_at desc, rowid desc limit 100`,
        )
        .all(...args) as Link[];
      const internal = userEmails();
      const found = await Promise.all(
        links.map(async (link) => {
          const got = await read(link);
          return got ? view(link, got.event, internal) : null;
        }),
      );
      return found
        .filter((v): v is AppointmentView => v !== null)
        .sort((a, b) => a.start.localeCompare(b.start));
    },

    async update(
      accountId: string,
      uid: string,
      changes: Partial<AppointmentInput>,
    ): Promise<AppointmentView> {
      const link = linkOf(accountId, uid);
      const found = await read(link);
      if (!found)
        throw new HttpError(404, "The event is no longer in the calendar.");
      const { event: current, etag } = found;
      if (current.status === "cancelled") {
        throw new HttpError(409, "The appointment is cancelled.");
      }
      let attendees = current.attendees;
      if (changes.participants) {
        // Kept people keep the answer they gave; new ones start at needs-action.
        const known = new Map(current.attendees.map((a) => [a.email, a]));
        attendees = dedupe(changes.participants, current.organizer.email).map(
          (a) => known.get(a.email) ?? a,
        );
      }
      const allDay = changes.allDay ?? current.allDay;
      if (
        allDay !== current.allDay &&
        (changes.start === undefined || changes.end === undefined)
      ) {
        throw new HttpError(
          422,
          "Give both start and end when switching between an all-day and a timed event.",
        );
      }
      if (
        changes.calendarId !== undefined &&
        changes.calendarId !== link.calendarId
      ) {
        await requireOwnCalendar(accountId, changes.calendarId);
        throw new HttpError(
          422,
          "An appointment cannot be moved to another calendar yet.",
        );
      }
      const timeZone = allDay
        ? null
        : changes.timeZone === undefined
          ? current.timeZone
          : changes.timeZone;
      const next: IcsEvent = {
        ...current,
        title: changes.title ?? current.title,
        start: changes.start ?? current.start,
        end: changes.end ?? current.end,
        allDay,
        timeZone,
        location:
          changes.location === undefined ? current.location : changes.location,
        description:
          changes.description === undefined
            ? current.description
            : changes.description,
        attendees,
        sequence: current.sequence + 1,
      };
      requireTimes(next.allDay, next.start, next.end, next.timeZone);
      if (Date.parse(next.end) <= Date.parse(next.start)) {
        throw new HttpError(422, "The end must be after the start.");
      }
      await write(link, next, etag ? { "if-match": etag } : {}, "update");
      const updated = view(link, next, userEmails());
      sink?.record(accountId, updated);
      return updated;
    },

    /** Mark the event cancelled: Stalwart tells the participants. Idempotent. */
    async cancel(accountId: string, uid: string): Promise<AppointmentView> {
      const link = linkOf(accountId, uid);
      const found = await read(link);
      if (!found)
        throw new HttpError(404, "The event is no longer in the calendar.");
      const { event: current, etag } = found;
      if (current.status === "cancelled") {
        return view(link, current, userEmails());
      }
      const next: IcsEvent = {
        ...current,
        status: "cancelled",
        sequence: current.sequence + 1,
      };
      await write(link, next, etag ? { "if-match": etag } : {}, "cancellation");
      const cancelled = view(link, next, userEmails());
      sink?.record(accountId, cancelled);
      return cancelled;
    },
  };
}
