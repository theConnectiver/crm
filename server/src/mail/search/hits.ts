// Mails and events that match a global search, for one Stalwart account.
// The account is always the caller's own (see routes.ts); nothing here takes
// an account from the request.

import { listEvents, type CalendarEvent } from "../../calendar/jmap.ts";
import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { getEmails, queryEmails } from "../jmap/email.ts";

export type MailHit = {
  id: string;
  subject: string;
  from: { name: string | null; email: string } | null;
  receivedAt: string | null;
};

export type EventHit = {
  id: string;
  title: string;
  place: string | null;
  /** Local start, `YYYY-MM-DDTHH:MM:SS`. */
  start: string;
};

const EVENT_PAGE = 200;
/** Events read per search: a search never walks a whole calendar. */
const MAX_EVENT_PAGES = 5;

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Newest mails of the account that contain every word (JMAP `Email/query` text filter). */
export async function searchMails(
  admin: StalwartAdminClient,
  accountId: string,
  words: readonly string[],
  limit: number,
): Promise<MailHit[]> {
  const page = await queryEmails(admin, accountId, {
    text: words.join(" "),
    limit,
  });
  const rows = await getEmails(admin, accountId, page.ids, [
    "id",
    "subject",
    "from",
    "receivedAt",
  ]);
  const byId = new Map(rows.map((e) => [str(e.id), e]));
  return page.ids.flatMap((id) => {
    const e = byId.get(id);
    if (!e) return [];
    const sender = Array.isArray(e.from) ? e.from[0] : undefined;
    const from =
      sender && typeof sender === "object" && !Array.isArray(sender)
        ? {
            name:
              typeof sender.name === "string" && sender.name !== ""
                ? sender.name
                : null,
            email: str(sender.email),
          }
        : null;
    return [
      {
        id,
        subject: str(e.subject),
        from,
        receivedAt: typeof e.receivedAt === "string" ? e.receivedAt : null,
      },
    ];
  });
}

/** First place name of a JSCalendar event, if it has one. */
function placeOf(event: CalendarEvent): string | null {
  const locations = event.locations;
  if (typeof locations !== "object" || locations === null) return null;
  for (const place of Object.values(locations)) {
    if (typeof place === "object" && place !== null) {
      const name = str((place as Record<string, unknown>).name);
      if (name !== "") return name;
    }
  }
  return null;
}

/**
 * Events of the account whose title or place contain every word, latest start
 * first. The text is matched here, not by the server: it reads at most
 * MAX_EVENT_PAGES * EVENT_PAGE events.
 */
export async function searchEvents(
  admin: StalwartAdminClient,
  accountId: string,
  words: readonly string[],
  limit: number,
): Promise<EventHit[]> {
  const hits: EventHit[] = [];
  for (let page = 0; page < MAX_EVENT_PAGES; page++) {
    const { events, total } = await listEvents(admin, accountId, {
      position: page * EVENT_PAGE,
      limit: EVENT_PAGE,
    });
    for (const event of events) {
      const title = str(event.title);
      const place = placeOf(event);
      const haystack = `${title} ${place ?? ""}`.toLowerCase();
      if (!words.every((word) => haystack.includes(word))) continue;
      hits.push({ id: event.id, title, place, start: str(event.start) });
    }
    if ((page + 1) * EVENT_PAGE >= total || events.length === 0) break;
  }
  return hits.sort((a, b) => b.start.localeCompare(a.start)).slice(0, limit);
}
