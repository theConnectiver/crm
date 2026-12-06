import {
  createHttpClient,
  type FetchLike,
} from "../../providers/http/httpClient";
import type { InvitedParticipant } from "../invitations/InvitationStatus";

export type Appointment = {
  uid: string;
  accountId: string;
  contactId: number | null;
  dealId: number | null;
  title: string;
  /** UTC, `2026-12-01T09:00:00Z`. */
  start: string;
  end: string;
  location: string | null;
  description: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  organizer: string;
  participants: (InvitedParticipant & { internal: boolean })[];
  /** All-day: `start` and `end` are `YYYY-MM-DD` dates and `end` is exclusive. Optional so older fixtures still type. */
  allDay?: boolean;
  /** JMAP id of the calendar the event is in; null for the default one. */
  calendarId?: string | null;
  /** IANA zone the event was written in; null for UTC and for all-day. */
  timeZone?: string | null;
};

export type AppointmentInput = {
  title: string;
  start: string;
  end: string;
  location?: string | null;
  description?: string | null;
  participants: { email: string; name?: string | null }[];
  contactId?: number;
  dealId?: number;
  /** `start` and `end` are `YYYY-MM-DD` dates, `end` exclusive. */
  allDay?: boolean;
  /** Create only; on update, only the stored calendar is accepted. */
  calendarId?: string;
  /** IANA zone; never sent with `allDay: true`. */
  timeZone?: string | null;
};

/** The `/api/calendar/accounts/:id/appointments` routes of the CRM server. */
export const createAppointmentsApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const root = (accountId: string) =>
    `/api/calendar/accounts/${encodeURIComponent(accountId)}/appointments`;
  const one = (accountId: string, uid: string) =>
    `${root(accountId)}/${encodeURIComponent(uid)}`;
  return {
    async create(accountId: string, input: AppointmentInput) {
      return (
        await http.request<Appointment>(root(accountId), {
          method: "POST",
          json: input,
        })
      ).data;
    },
    async update(
      accountId: string,
      uid: string,
      changes: Partial<Omit<AppointmentInput, "contactId" | "dealId">>,
    ) {
      return (
        await http.request<Appointment>(one(accountId, uid), {
          method: "PATCH",
          json: changes,
        })
      ).data;
    },
    async cancel(accountId: string, uid: string) {
      return (
        await http.request<Appointment>(`${one(accountId, uid)}/cancel`, {
          method: "POST",
          json: {},
        })
      ).data;
    },
    async get(accountId: string, uid: string) {
      return (await http.request<Appointment>(one(accountId, uid))).data;
    },
    async list(
      accountId: string,
      filter: { contactId?: number; dealId?: number } = {},
    ) {
      const query = new URLSearchParams();
      if (filter.contactId !== undefined)
        query.set("contactId", String(filter.contactId));
      if (filter.dealId !== undefined)
        query.set("dealId", String(filter.dealId));
      const qs = query.size > 0 ? `?${query}` : "";
      return (await http.request<Appointment[]>(`${root(accountId)}${qs}`))
        .data;
    },
  };
};

export type AppointmentsApi = ReturnType<typeof createAppointmentsApi>;
