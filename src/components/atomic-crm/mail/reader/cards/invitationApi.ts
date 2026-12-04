import {
  createHttpClient,
  type HttpClient,
} from "../../../providers/http/httpClient";

export type InvitationAnswer = "accepted" | "tentative" | "declined";

export type MailInvitation = {
  method: string | null;
  uid: string;
  allDay: boolean;
  start: { utc: string; local: string; zone: string | null };
  summary: string;
  location: string | null;
  organizer: { email: string; name: string | null } | null;
  verified: boolean;
  localCopy: { state: string; eventId: string | null };
};

export type AnswerResult = {
  eventId: string;
  created: boolean;
  previousStatus: string | null;
  status: InvitationAnswer;
  replied: boolean;
};

const message = (accountId: string, messageId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}/messages/${encodeURIComponent(messageId)}/invitation`;

/** Client of the invitation routes: the server reads the .ics and sends the REPLY. */
export const createInvitationCardApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async get(accountId: string, messageId: string) {
    const { data } = await client.request<{
      invitation: MailInvitation | null;
    }>(message(accountId, messageId));
    return data.invitation;
  },
  async answer(
    accountId: string,
    messageId: string,
    status: InvitationAnswer,
  ): Promise<AnswerResult> {
    const { data } = await client.request<AnswerResult>(
      `${message(accountId, messageId)}/answer`,
      { method: "POST", json: { status } },
    );
    return data;
  },
  async removeEvent(accountId: string, eventId: string) {
    await client.request(
      `/api/calendar/accounts/${encodeURIComponent(accountId)}/events/${encodeURIComponent(eventId)}`,
      { method: "DELETE" },
    );
  },
});

export type InvitationCardApi = ReturnType<typeof createInvitationCardApi>;
