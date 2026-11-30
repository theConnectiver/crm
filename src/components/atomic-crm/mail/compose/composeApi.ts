import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type Recipient = { name?: string; email: string };
export type Suggestion = Recipient & { contactId: number };

export type Identity = {
  id: string;
  name: string;
  email: string;
  signatureHtml: string;
};

export type ComposeLimits = {
  attachmentMaxBytes: number;
  maxRecipients: number;
  maxAttachments: number;
};

export type AttachmentRef = {
  blobId: string;
  name: string;
  type: string;
  size: number;
};

export const REPLY_MODES = ["reply", "replyAll", "forward"] as const;
export type ReplyMode = (typeof REPLY_MODES)[number];

/** What is saved or sent. There is no `from`: the sender is the identity. */
export type ComposeBody = {
  identityId: string;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  subject: string;
  html: string;
  attachments: AttachmentRef[];
  reply?: { emailId: string; mode: ReplyMode };
  draftId?: string;
};

export type Prefill = {
  mode: ReplyMode;
  identityId: string | null;
  to: Recipient[];
  cc: Recipient[];
  subject: string;
  quoteHtml: string;
  quoteAuthor: string;
  quoteDate: string | null;
  attachments: AttachmentRef[];
};

export type DraftView = {
  id: string;
  identityId: string | null;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  subject: string;
  html: string;
  attachments: AttachmentRef[];
};

const root = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;

/** Client of the composer routes. The server decides which sender and which mailbox are allowed. */
export const createComposeApi = (client: HttpClient = createHttpClient()) => ({
  async identities(
    accountId: string,
  ): Promise<{ identities: Identity[]; limits: ComposeLimits }> {
    const { data } = await client.request<{
      identities: Identity[];
      limits: ComposeLimits;
    }>(`${root(accountId)}/identities`);
    return data;
  },
  /** Contacts of the shared book matching the typed letters (the server wants at least three). */
  async suggest(accountId: string, q: string): Promise<Suggestion[]> {
    const { data } = await client.request<Suggestion[]>(
      `${root(accountId)}/recipients?q=${encodeURIComponent(q)}`,
    );
    return data;
  },
  async replyPrefill(
    accountId: string,
    emailId: string,
    mode: ReplyMode,
  ): Promise<Prefill> {
    const { data } = await client.request<Prefill>(
      `${root(accountId)}/messages/${encodeURIComponent(emailId)}/reply?mode=${mode}`,
    );
    return data;
  },
  async readDraft(accountId: string, id: string): Promise<DraftView> {
    const { data } = await client.request<DraftView>(
      `${root(accountId)}/drafts/${encodeURIComponent(id)}`,
    );
    return data;
  },
  async saveDraft(
    accountId: string,
    body: ComposeBody,
  ): Promise<{ id: string }> {
    const { data } = await client.request<{ id: string }>(
      `${root(accountId)}/drafts`,
      { method: "POST", json: body },
    );
    return data;
  },
  async send(
    accountId: string,
    body: ComposeBody,
  ): Promise<{ id: string; submissionId: string }> {
    const { data } = await client.request<{ id: string; submissionId: string }>(
      `${root(accountId)}/send`,
      { method: "POST", json: body },
    );
    return data;
  },
  /** Uploads the file to the mailbox's blob store; the answer is what a draft or a send names. */
  async upload(accountId: string, file: File): Promise<AttachmentRef> {
    const { data } = await client.request<AttachmentRef>(
      `${root(accountId)}/blobs?name=${encodeURIComponent(file.name)}`,
      { method: "POST", file },
    );
    return data;
  },
});

export type ComposeApi = ReturnType<typeof createComposeApi>;
