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

export type { SplitBody } from "./quoteSplit";
/** A thread message flagged by `isOwn` (sent from one of our identities, Sent folder included). */
export type ConversationItem = ThreadItem & { own: boolean };

/** An appointment read in the text of a message (French, read in Europe/Paris). */
export type SuggestedAppointment = {
  /** `2026-12-08T14:00:00+01:00`. */
  start: string;
  end?: string;
  allDay: false;
  title: string;
  place?: string;
};

export type SuggestionOutcome = "dismissed" | "inserted";

export type AppointmentSuggestions = {
  messageId: string;
  /** Empty once the caller added or dismissed the suggestion (`outcome` is then set). */
  candidates: SuggestedAppointment[];
  outcome: SuggestionOutcome | null;
};

const accountPath = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;

/** Download address of a blob: the server always answers it as an attachment. */
export const blobPath = (accountId: string, blobId: string, name: string) =>
  `${accountPath(accountId)}/blobs/${encodeURIComponent(blobId)}?name=${encodeURIComponent(name)}`;

/**
 * Frame rights: the frame stays an opaque origin (never `allow-same-origin`).
 * `allow-scripts` only runs the server's nonce-bound script (the CSP allows no
 * other one); it reports its height by postMessage. Links open in a new tab
 * (`allow-popups`) that is not sandboxed itself.
 */
export const FRAME_SANDBOX =
  "allow-scripts allow-popups allow-popups-to-escape-sandbox";

/** Page of one message, with its own CSP, to use as the `src` of a frame. */
export const renderPath = (
  accountId: string,
  messageId: string,
  { showImages, quote }: { showImages: boolean; quote?: "show" | "hide" },
) =>
  `${accountPath(accountId)}/messages/${encodeURIComponent(messageId)}/render?images=${showImages}${quote ? `&quote=${quote}` : ""}`;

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
  /** The appointments proposed by the text of one message; nothing is created. */
  async getAppointments(
    accountId: string,
    messageId: string,
  ): Promise<AppointmentSuggestions> {
    const { data } = await client.request<AppointmentSuggestions>(
      `${accountPath(accountId)}/messages/${encodeURIComponent(messageId)}/appointments`,
    );
    return data;
  },
  /** Remember that the suggestion was added (with the event uid) or dismissed. */
  async setOutcome(
    accountId: string,
    messageId: string,
    outcome: { action: SuggestionOutcome; eventId?: string },
  ): Promise<void> {
    await client.request(
      `${accountPath(accountId)}/messages/${encodeURIComponent(messageId)}/appointments/outcome`,
      { method: "POST", json: outcome },
    );
  },
  /** Forget the outcome (undo): the suggestion is proposed again. */
  async clearOutcome(accountId: string, messageId: string): Promise<void> {
    await client.request(
      `${accountPath(accountId)}/messages/${encodeURIComponent(messageId)}/appointments/outcome`,
      { method: "DELETE" },
    );
  },
});

export type ReaderApi = ReturnType<typeof createReaderApi>;
