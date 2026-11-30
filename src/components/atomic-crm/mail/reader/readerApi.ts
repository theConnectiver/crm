import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type ReaderAddress = { name: string | null; email: string };

export type MessageContent = {
  id: string;
  threadId: string | null;
  subject: string;
  from: ReaderAddress[];
  to: ReaderAddress[];
  cc: ReaderAddress[];
  replyTo: ReaderAddress[];
  receivedAt: string | null;
  /** Sanitized HTML document with its own CSP, made for a sandboxed frame. */
  document: string;
  text: string;
  /** Remote images in the body (blocked unless `imagesShown`). */
  remoteImages: number;
  imagesShown: boolean;
  attachments: {
    blobId: string;
    name: string;
    type: string;
    size: number;
    inline: boolean;
  }[];
};

export type ThreadItem = {
  id: string;
  from: ReaderAddress[];
  subject: string;
  preview: string;
  receivedAt: string | null;
  keywords: Record<string, boolean>;
  hasAttachment: boolean;
};

export type Thread = { threadId: string; items: ThreadItem[] };

const accountPath = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;

/** Download address of a blob: the server always answers it as an attachment. */
export const blobPath = (accountId: string, blobId: string, name: string) =>
  `${accountPath(accountId)}/blobs/${encodeURIComponent(blobId)}?name=${encodeURIComponent(name)}`;

/** Client of the safe-reading routes. The server sanitizes; this code never touches message HTML. */
export const createReaderApi = (client: HttpClient = createHttpClient()) => ({
  /** One message. Remote images stay blocked unless `showImages` is true (this call only). */
  async getContent(
    accountId: string,
    messageId: string,
    { showImages = false }: { showImages?: boolean } = {},
  ): Promise<MessageContent> {
    const { data } = await client.request<MessageContent>(
      `${accountPath(accountId)}/messages/${encodeURIComponent(messageId)}/content?images=${showImages}`,
    );
    return data;
  },
  async getThread(accountId: string, threadId: string): Promise<Thread> {
    const { data } = await client.request<Thread>(
      `${accountPath(accountId)}/threads/${encodeURIComponent(threadId)}`,
    );
    return data;
  },
});

export type ReaderApi = ReturnType<typeof createReaderApi>;
