import { createContext, useContext } from "react";
import {
  createHttpClient,
  type FetchLike,
} from "../../providers/http/httpClient";
import type { CalendarEvent } from "./recurrence";

export type CalendarAccount = { accountId: string; email: string };
export type CalendarInfo = {
  id: string;
  name?: string;
  color?: string | null;
};

const PAGE = 200;

/** The `/api/calendar/*` routes of the CRM server (access rules are enforced there). */
export const createCalendarApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const get = async <T>(path: string): Promise<T> =>
    (await http.request<T>(`/api/calendar${path}`)).data;
  const account = (id: string) => `/accounts/${encodeURIComponent(id)}`;
  return {
    listAccounts: () => get<CalendarAccount[]>("/accounts"),
    listCalendars: (accountId: string) =>
      get<CalendarInfo[]>(`${account(accountId)}/calendars`),
    /**
     * Every event that starts before `to`, page by page. The server answers
     * with stored events, not occurrences, and filters on the first start: a
     * series that began long ago must still come back, so there is no lower bound.
     */
    async listEventsBefore(
      accountId: string,
      to: string,
    ): Promise<CalendarEvent[]> {
      const events: CalendarEvent[] = [];
      for (let position = 0; ; position += PAGE) {
        const page = await get<{ events: CalendarEvent[]; total: number }>(
          `${account(accountId)}/events?to=${encodeURIComponent(to)}&position=${position}&limit=${PAGE}`,
        );
        events.push(...page.events);
        if (page.events.length === 0 || events.length >= page.total) break;
      }
      return events;
    },
  };
};

export type CalendarApi = ReturnType<typeof createCalendarApi>;

export const CalendarApiContext = createContext<CalendarApi | undefined>(
  undefined,
);
const defaultApi = createCalendarApi();

export const useCalendarApi = (): CalendarApi =>
  useContext(CalendarApiContext) ?? defaultApi;
