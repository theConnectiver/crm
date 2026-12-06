import type { AttachmentRef } from "../../mail/compose/composeApi";
import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type ComposeContext = {
  /** The contact's addresses, the one used last first. */
  addresses: {
    address: string;
    kind: string;
    isPrimary: boolean;
    lastAt: number | null;
  }[];
  /** "Re: <last subject>", or "" when nothing was exchanged yet. */
  subject: string;
  replyToEmailId: string | null;
};

/** What the server takes: no `from`, no `to`; the recipient is `addressId`. */
export type HubSendBody = {
  identityId: string;
  addressId: string;
  html: string;
  subject: string;
  attachments: AttachmentRef[];
  draftId?: string;
  idempotencyKey: string;
};

/** Client of the hub composer routes. The server checks sender and recipient. */
export const createHubSendApi = (client: HttpClient = createHttpClient()) => ({
  async composeContext(contactId: number | string): Promise<ComposeContext> {
    const { data } = await client.request<ComposeContext>(
      `/api/contacts/${contactId}/compose-context`,
    );
    return data;
  },
  async send(
    contactId: number | string,
    body: HubSendBody,
  ): Promise<{ emailId: string; replayed: boolean }> {
    const { data } = await client.request<{
      emailId: string;
      replayed: boolean;
    }>(`/api/contacts/${contactId}/messages`, { method: "POST", json: body });
    return data;
  },
});

export type HubSendApi = ReturnType<typeof createHubSendApi>;
