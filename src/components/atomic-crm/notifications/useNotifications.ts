import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { toast } from "sonner";

import { useHubEvents, NOTIFICATIONS_KEY } from "../hub/events/useHubEvents";
import {
  createNotificationsApi,
  type AppNotification,
  type NotificationList,
  type NotificationsApi,
} from "./notificationsApi";

export const notificationsApi = createNotificationsApi();
/** The bell refreshes this often; the notification screen is live instead. */
export const BELL_REFRESH_MS = 60_000;
/**
 * The bell waits this long before its first fetch, so a screen that is left
 * at once (or a burst of page loads) adds no request: the shell loads first.
 */
export const BELL_FIRST_FETCH_MS = 4_000;

/**
 * The caller's notifications. With `live`, the shared event stream keeps them
 * fresh (its polling fallback refreshes the key too). Without it (the bell,
 * mounted on every screen) no stream is opened: one fetch on mount, then a slow refresh.
 */
export const useNotifications = (
  api: NotificationsApi = notificationsApi,
  { live = true }: { live?: boolean } = {},
) => {
  const [ready, setReady] = useState(live);
  useEffect(() => {
    if (live) return;
    const timer = setTimeout(() => setReady(true), BELL_FIRST_FETCH_MS);
    return () => clearTimeout(timer);
  }, [live]);
  const query = useQuery({
    enabled: ready,
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => api.list(),
    retry: false,
    // One shared fetch per window: route changes, remounts and tab focus reuse
    // the cache. A failed fetch (e.g. a 429) keeps the last data; the next
    // interval or event retries it.
    staleTime: BELL_REFRESH_MS,
    refetchOnWindowFocus: false,
    refetchInterval: live ? false : BELL_REFRESH_MS,
  });
  return query;
};

/** Opens the live stream while the caller is mounted (the notification screen). */
export const useLiveNotifications = (
  api: NotificationsApi = notificationsApi,
) => {
  useHubEvents();
  return useNotifications(api, { live: true });
};

/**
 * Mark-read actions shared by the bell and the notification screen. The cached
 * list (and so the badge) updates at once; a failure restores it and toasts.
 */
export const useNotificationActions = (
  api: NotificationsApi = notificationsApi,
) => {
  const queryClient = useQueryClient();
  const translate = useTranslate();
  /** Marks one notification read, or all of them without an `id`. */
  const apply = async (id?: number) => {
    const previous =
      queryClient.getQueryData<NotificationList>(NOTIFICATIONS_KEY);
    const hit = (n: AppNotification) => id === undefined || n.id === id;
    if (previous) {
      const items = previous.items.map((n) =>
        hit(n) ? { ...n, read: true } : n,
      );
      const wasUnread = previous.items.some((n) => hit(n) && !n.read);
      queryClient.setQueryData(NOTIFICATIONS_KEY, {
        items,
        unread: id === undefined ? 0 : previous.unread - +wasUnread,
      });
    }
    try {
      await (id === undefined ? api.markAllRead() : api.markRead(id));
    } catch {
      queryClient.setQueryData(NOTIFICATIONS_KEY, previous);
      toast.error(translate("crm.errors.generic"));
    }
    void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
  };
  return { markRead: apply, markAllRead: () => apply() };
};
