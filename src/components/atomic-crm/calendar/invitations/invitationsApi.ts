import { createContext, useContext } from "react";
import {
  createHttpClient,
  type FetchLike,
} from "../../providers/http/httpClient";
import type { CalendarEvent } from "../views/recurrence";

export type InvitationAnswer = "accepted" | "tentative" | "declined";

/** The reply route of the CRM server: the answer goes into the account's own copy of the event. */
export const createInvitationsApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  return {
    async answer(
      accountId: string,
      eventId: string,
      status: InvitationAnswer,
    ): Promise<CalendarEvent> {
      const { data } = await http.request<CalendarEvent>(
        `/api/calendar/accounts/${encodeURIComponent(accountId)}/events/${encodeURIComponent(eventId)}/reply`,
        { method: "POST", json: { status } },
      );
      return data;
    },
  };
};

export type InvitationsApi = ReturnType<typeof createInvitationsApi>;

export const InvitationsApiContext = createContext<InvitationsApi | undefined>(
  undefined,
);
const defaultApi = createInvitationsApi();

export const useInvitationsApi = (): InvitationsApi =>
  useContext(InvitationsApiContext) ?? defaultApi;
