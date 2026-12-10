import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type NotificationKind = "approval" | "reminder" | "mail" | "other";

export type AppNotification = {
  id: number;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  createdAt: string;
  read: boolean;
};

export type NotificationList = { items: AppNotification[]; unread: number };

/** Client of the `/api/notifications` routes (session). */
export const createNotificationsApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(): Promise<NotificationList> {
    return (await client.request<NotificationList>("/api/notifications")).data;
  },
  async markRead(id: number): Promise<NotificationList> {
    return (
      await client.request<NotificationList>(`/api/notifications/${id}/read`, {
        method: "POST",
      })
    ).data;
  },
  async markAllRead(): Promise<NotificationList> {
    return (
      await client.request<NotificationList>("/api/notifications/read-all", {
        method: "POST",
      })
    ).data;
  },
});

/** Only an address inside the app is followed; anything else goes to the list. */
export const safeTarget = (url: string): string =>
  url.startsWith("/") && !url.startsWith("//") ? url : "/notifications";

export type NotificationsApi = ReturnType<typeof createNotificationsApi>;
