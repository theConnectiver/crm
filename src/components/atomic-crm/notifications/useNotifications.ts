import { useQuery } from "@tanstack/react-query";

import { useHubEvents, NOTIFICATIONS_KEY } from "../hub/events/useHubEvents";
import {
  createNotificationsApi,
  type NotificationsApi,
} from "./notificationsApi";

export const notificationsApi = createNotificationsApi();
/** The bell refreshes this often; the notification screen is live instead. */
export const BELL_REFRESH_MS = 60_000;

/**
 * The caller's notifications. With `live`, the shared event stream keeps them
 * fresh (its polling fallback refreshes the key too). Without it (the bell,
 * mounted on every screen) no stream is opened: one fetch on mount, then a slow refresh.
 */
export const useNotifications = (
  api: NotificationsApi = notificationsApi,
  { live = true }: { live?: boolean } = {},
) => {
  const query = useQuery({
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
