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

export type MailAddress = { name: string | null; email: string };

export type MailMessage = {
  id: string;
  threadId: string | null;
  mailboxIds: Record<string, boolean>;
  keywords: Record<string, boolean>;
  from: MailAddress[];
  subject: string;
  preview: string;
  receivedAt: string | null;
  size: number;
  hasAttachment: boolean;
  /** Set by the unified inbox: the account the message belongs to. */
  accountId?: string;
};

export type MessagePage = {
  total: number;
  position: number;
  items: MailMessage[];
};

export type MessageQuery = {
  mailboxId?: string;
  q?: string;
  position?: number;
  limit?: number;
  sort?: "receivedAt" | "from" | "subject" | "size";
  order?: "asc" | "desc";
  /** Server-side filters; `true` turns one on. */
  hasAttachment?: boolean;
  unread?: boolean;
  starred?: boolean;
  /** UTC instants (`2026-01-31T00:00:00Z`): received at or after / before. */
  after?: string;
  before?: string;
  from?: string;
  subject?: string;
};

export type MessageAction =
  | "markRead"
  | "markUnread"
  | "flag"
  | "unflag"
  | "move"
  | "archive"
  | "trash"
  | "destroy";

export type ActionResult = {
  updated: string[];
  failed: { id: string; type: string; message: string }[];
};

const accountPath = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;

/** Client of the mail routes. The server decides who may open which mailbox. */
export const createMailApi = (client: HttpClient = createHttpClient()) => ({
  /** Mailboxes the signed-in user may open: themselves, or every user for the super-admin. */
  async listAccounts(): Promise<MailAccount[]> {
    const { data } = await client.request<MailAccount[]>("/api/mail/accounts");
    return data;
  },
  /** Folders of a mailbox account; the server refuses an account the user may not open. */
  async listMailboxes(accountId: string): Promise<Mailbox[]> {
    const { data } = await client.request<Mailbox[]>(
      `${accountPath(accountId)}/mailboxes`,
    );
    return data;
  },
  /** One page of messages: a folder, or a search over the whole mailbox. */
  async listMessages(
    accountId: string,
    query: MessageQuery = {},
  ): Promise<MessagePage> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    const { data } = await client.request<MessagePage>(
      `${accountPath(accountId)}/messages?${params}`,
    );
    return data;
  },
  /** Inboxes of every account the user may open, merged, newest first. */
  async listUnified(
    query: { position?: number; limit?: number; unread?: boolean } = {},
  ): Promise<MessagePage> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, String(value));
    }
    const { data } = await client.request<MessagePage>(
      `/api/mail/inboxes/messages?${params}`,
    );
    return data;
  },
  /** Act on messages; a message that could not be changed comes back in `failed`. */
  async act(
    accountId: string,
    body: { ids: string[]; action: MessageAction; mailboxId?: string },
  ): Promise<ActionResult> {
    const { data } = await client.request<ActionResult>(
      `${accountPath(accountId)}/messages/actions`,
      { method: "POST", json: body },
    );
    return data;
  },
  async createFolder(
    accountId: string,
    body: { name: string; parentId?: string | null },
  ): Promise<{ id: string }> {
    const { data } = await client.request<{ id: string }>(
      `${accountPath(accountId)}/mailboxes`,
      { method: "POST", json: body },
    );
    return data;
  },
  /** Rename a folder or change its subscription. */
  async updateFolder(
    accountId: string,
    mailboxId: string,
    patch: { name?: string; isSubscribed?: boolean },
  ): Promise<void> {
    await client.request(
      `${accountPath(accountId)}/mailboxes/${encodeURIComponent(mailboxId)}`,
      { method: "PATCH", json: patch },
    );
  },
  /** Stalwart refuses a folder that still holds messages; the error carries its message. */
  async deleteFolder(accountId: string, mailboxId: string): Promise<void> {
    await client.request(
      `${accountPath(accountId)}/mailboxes/${encodeURIComponent(mailboxId)}`,
      { method: "DELETE" },
    );
  },
});

export type MailApi = ReturnType<typeof createMailApi>;
