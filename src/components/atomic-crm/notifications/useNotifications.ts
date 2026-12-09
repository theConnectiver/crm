import { useQuery } from "@tanstack/react-query";

import { useHubEvents, NOTIFICATIONS_KEY } from "../hub/events/useHubEvents";
import {
  createNotificationsApi,
  type NotificationsApi,
} from "./notificationsApi";

export const notificationsApi = createNotificationsApi();
const REFRESH_MS = 60_000;

/** The caller's notifications; live through the shared event stream. */
export const useNotifications = (api: NotificationsApi = notificationsApi) => {
  useHubEvents();
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => api.list(),
    refetchInterval: REFRESH_MS,
    retry: false,
  });
};
