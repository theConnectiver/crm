import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type MailLinkEntity = "task" | "deal" | "note" | "contact";

export type MailLink = {
  id: number;
  account_id: string;
  message_id: string;
  thread_id: string | null;
  entity_type: MailLinkEntity;
  entity_id: number;
  created_at: string;
};

const accountPath = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;

/** Client of the mail link routes: a stored link between a mail and a record made from it. */
export const createMailLinksApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async create(
    accountId: string,
    link: {
      messageId: string;
      threadId?: string | null;
      entityType: MailLinkEntity;
      entityId: number;
    },
  ): Promise<MailLink> {
    const { data } = await client.request<MailLink>(
      `${accountPath(accountId)}/links`,
      { method: "POST", json: link },
    );
    return data;
  },
  /** The caller's own links to one record (empty for anyone else). */
  async forEntity(
    accountId: string,
    entityType: MailLinkEntity,
    entityId: number,
  ): Promise<MailLink[]> {
    const { data } = await client.request<{ links: MailLink[] }>(
      `${accountPath(accountId)}/links?entityType=${entityType}&entityId=${entityId}`,
    );
    return data.links;
  },
  async remove(accountId: string, id: number): Promise<void> {
    await client.request(`${accountPath(accountId)}/links/${id}`, {
      method: "DELETE",
    });
  },
});

export type MailLinksApi = ReturnType<typeof createMailLinksApi>;
