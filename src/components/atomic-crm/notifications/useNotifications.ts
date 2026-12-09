import { useQuery } from "@tanstack/react-query";

import { useHubEvents, NOTIFICATIONS_KEY } from "../hub/events/useHubEvents";
import {
  createNotificationsApi,
  type NotificationsApi,
} from "./notificationsApi";

export const notificationsApi = createNotificationsApi();

/** The caller's notifications; live through the shared event stream (its polling fallback refreshes the key too). */
export const useNotifications = (api: NotificationsApi = notificationsApi) => {
  useHubEvents();
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => api.list(),
    retry: false,
  });
};
