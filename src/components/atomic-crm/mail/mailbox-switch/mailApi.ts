import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type MailAccount = { accountId: string; email: string };

export type Mailbox = {
  id: string;
  name: string;
  parentId: string | null;
  role: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  isSubscribed: boolean;
};

/** Client of the mail routes. The server decides who may open which mailbox. */
export const createMailApi = (client: HttpClient = createHttpClient()) => ({
  /** Mailboxes the signed-in user may open: themselves, or every user for the super-admin. */
  async listAccounts(): Promise<MailAccount[]> {
    const { data } = await client.request<MailAccount[]>("/api/mail/accounts");
    return data;
  },
  /** Folders of a mailbox account; the user's own when `accountId` is omitted. */
  async listMailboxes(accountId?: string): Promise<Mailbox[]> {
    const query =
      accountId === undefined
        ? ""
        : `?account=${encodeURIComponent(accountId)}`;
    const { data } = await client.request<Mailbox[]>(
      `/api/mail/mailboxes${query}`,
    );
    return data;
  },
});

export type MailApi = ReturnType<typeof createMailApi>;
