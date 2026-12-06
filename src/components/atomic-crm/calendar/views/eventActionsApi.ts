import { createContext, useContext } from "react";
import {
  createHttpClient,
  type FetchLike,
} from "../../providers/http/httpClient";

/** The delete route of one event of an account's calendar. */
export const createEventActionsApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  return {
    async deleteEvent(accountId: string, eventId: string): Promise<void> {
      await http.request(
        `/api/calendar/accounts/${encodeURIComponent(accountId)}/events/${encodeURIComponent(eventId)}`,
        { method: "DELETE" },
      );
    },
  };
};

export type EventActionsApi = ReturnType<typeof createEventActionsApi>;

export const EventActionsApiContext = createContext<
  EventActionsApi | undefined
>(undefined);
const defaultApi = createEventActionsApi();

export const useEventActionsApi = (): EventActionsApi =>
  useContext(EventActionsApiContext) ?? defaultApi;
