import type { ReaderApi } from "../../mail/reader/readerApi";
import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

/** The kinds the timeline route can return (server/src/hub/timeline.ts). */
export type TimelineKind =
  | "mail"
  | "event"
  | "invitation"
  | "detected"
  | "note"
  | "task"
  | "deal"
  | "link";

/** A mail row: metadata only, never a body (D-H3, D-H4). */
export type MailItem = {
  id: string;
  kind: "mail";
  ts: number;
  threadId: string | null;
  direction: "in" | "out";
  mailboxRole: string | null;
  subject: string;
  hasAttachment: boolean;
  senderVerified: boolean | null;
};

/** Every other kind: its fields are read by its own card (HUB-17, HUB-18). */
export type OtherItem = {
  id: string;
  kind: Exclude<TimelineKind, "mail">;
  ts: number;
} & Record<string, unknown>;

export type TimelineItem = MailItem | OtherItem;

export type TimelinePage = { items: TimelineItem[]; nextCursor: string | null };

/** What a card of the registry receives. */
export type CardProps = {
  item: TimelineItem;
  /** First name of the hub contact, used in the accessible label. */
  contactName: string;
  reader: ReaderApi;
};

export const TIMELINE_PAGE_SIZE = 30;

/** Client of `GET /api/contacts/:id/timeline` (HUB-6, keyset, newest first). */
export const createTimelineApi = (client: HttpClient = createHttpClient()) => ({
  async getPage(
    contactId: number | string,
    {
      kinds,
      cursor,
      limit = TIMELINE_PAGE_SIZE,
    }: {
      kinds: readonly TimelineKind[];
      cursor: string | null;
      limit?: number;
    },
  ): Promise<TimelinePage> {
    const query = new URLSearchParams({
      kinds: kinds.join(","),
      limit: String(limit),
    });
    if (cursor) query.set("cursor", cursor);
    const { data } = await client.request<TimelinePage>(
      `/api/contacts/${encodeURIComponent(String(contactId))}/timeline?${query.toString()}`,
    );
    return data;
  },
});

export type TimelineApi = ReturnType<typeof createTimelineApi>;

export const timelineApi = createTimelineApi();
