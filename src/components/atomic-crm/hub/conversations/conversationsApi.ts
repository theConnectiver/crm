import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

/** A row of `GET /api/mail/conversations` (server/src/hub/conversations.ts). */
export type ConversationRow = {
  key: string;
  contactId: number | null;
  address: string | null;
  displayName: string;
  lastAt: number;
  lastSubject: string;
  lastDirection: "in" | "out";
  unreadCount: number;
  ambiguous: boolean;
  pinned: boolean;
  snoozedUntil: number | null;
};

export type SnoozePreset = "later_today" | "tomorrow" | "weekend" | "next_week";
export type SnoozeChoice = { preset: SnoozePreset } | { until: number };

const path = (key: string, part: "snooze" | "pin") =>
  `/api/mail/conversations/${encodeURIComponent(key)}/${part}`;

/** Client of the conversation list, snooze and pin routes (CAL-4). */
export const createConversationsApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(snoozed: boolean): Promise<ConversationRow[]> {
    const { data } = await client.request<{ items: ConversationRow[] }>(
      `/api/mail/conversations?limit=100${snoozed ? "&snoozed=true" : ""}`,
    );
    return data.items;
  },
  async snooze(key: string, choice: SnoozeChoice): Promise<void> {
    await client.request(path(key, "snooze"), { method: "PUT", json: choice });
  },
  async wake(key: string): Promise<void> {
    await client.request(path(key, "snooze"), { method: "DELETE" });
  },
  async pin(key: string): Promise<void> {
    await client.request(path(key, "pin"), { method: "PUT" });
  },
  async unpin(key: string): Promise<void> {
    await client.request(path(key, "pin"), { method: "DELETE" });
  },
});
