import type { SearchResult } from "../types";

/** What `GET /api/search/messaging` answers: the user's own mails and events. */
export type MessagingSearch = {
  mails: {
    id: string;
    subject: string;
    from: { name: string | null; email: string } | null;
    receivedAt: string | null;
  }[];
  events: {
    id: string;
    title: string;
    place: string | null;
    /** Local start, `YYYY-MM-DDTHH:MM:SS`. */
    start: string;
  }[];
  unavailable: ("mails" | "events")[];
};

/** Providers that can search mails and events (the HTTP one); others only have CRM records. */
export type MessagingSearchProvider = {
  searchMessaging?: (query: string, limit: number) => Promise<MessagingSearch>;
};

/** The answer as result rows, so they are grouped and shown like CRM records. */
export const messagingResults = (found: MessagingSearch): SearchResult[] => [
  ...found.mails.map((mail) => ({
    resource: "mails" as const,
    record_id: mail.id,
    title: mail.subject,
    subtitle: mail.from ? mail.from.name || mail.from.email : null,
    contact_id: null,
    deal_id: null,
    date: mail.receivedAt,
    content: mail.subject,
  })),
  ...found.events.map((event) => ({
    resource: "events" as const,
    record_id: event.id,
    title: event.title,
    subtitle: event.place,
    contact_id: null,
    deal_id: null,
    date: event.start,
    content: event.title,
  })),
];
