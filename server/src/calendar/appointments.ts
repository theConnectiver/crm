// Appointments (CA4, ADR-013). The event is written by CalDAV `PUT` into the
// organizer's calendar with the administration key: Stalwart then invites the
// participants hosted on the server (spike V1, B(b)). JMAP `CalendarEvent/set`
// sends nothing, so it is not used here.
//
// The CRM keeps only a link (event uid, contact, deal, organizer account) in
// `appointments`; the event itself stays in Stalwart and is read back from it.
//
// Participants outside the server: the CRM sends NO iMIP mail (ADR-013 leaves
// the duplicate-invitation question open; OP8 settles it with a real external
// mailbox). Whether Stalwart mails them after the `PUT` is not observed yet.

import { randomUUID } from "node:crypto";
import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import { isUnsafeDavPath } from "../stalwart/admin/client.ts";
import { JmapHttpError, JmapTimeoutError } from "../stalwart/errors.ts";
import {
  buildIcs,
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
};

export type AppointmentView = {
  uid: string;
  accountId: string;
  contactId: number | null;
  dealId: number | null;
  title: string;
  start: string;
  end: string;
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

/** The calendar collection of the organizer: `default` when listed, else the first one. */
async function findCollection(
  admin: StalwartAdminClient,
  email: string,
): Promise<string> {
  const home = homeOf(email);
  const listing = await admin.dav({
    method: "PROPFIND",
    path: home,
    headers: { depth: "1", "content-type": "application/xml" },
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
  });
  if (listing.status === 207) {
    const hrefs = [
      ...listing.text.matchAll(/<[A-Za-z0-9:]*href>([^<]+)</g),
    ].map((m) => m[1]!);
    const collections = hrefs.filter(
      (h) =>
        h.startsWith(home) &&
        h !== home &&
        h.endsWith("/") &&
        !isUnsafeDavPath(h),
    );
    const chosen =
      collections.find((h) => h.endsWith("/default/")) ?? collections[0];
    if (chosen) return chosen;
  }
  return `${home}default/`;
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
      const collection = await findCollection(admin, email);
      const link: Link = {
        uid,
        organizerAccountId: accountId,
        contactId,
        dealId,
        resourceHref: `${collection}${uid}.ics`,
      };
      const event: IcsEvent = {
        uid,
        title: input.title,
        start: input.start,
        end: input.end,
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
           (uid, organizer_account_id, contact_id, deal_id, resource_href)
         values (?, ?, ?, ?, ?)`,
      ).run(uid, accountId, contactId, dealId, link.resourceHref);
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
      const next: IcsEvent = {
        ...current,
        title: changes.title ?? current.title,
        start: changes.start ?? current.start,
        end: changes.end ?? current.end,
        location:
          changes.location === undefined ? current.location : changes.location,
        description:
          changes.description === undefined
            ? current.description
            : changes.description,
        attendees,
        sequence: current.sequence + 1,
      };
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
