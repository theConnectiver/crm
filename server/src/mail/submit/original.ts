// The message a reply or a forward answers: read from the account of the URL
// (so the id of another mailbox is "not found"), then turned into the fields
// the composer prefills. Headers that thread the reply are computed here, not
// taken from the browser.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { JsonObject } from "../../stalwart/client.ts";
import { HttpError } from "../../errors.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";
import { isValidAddress, type Recipient } from "./addresses.ts";
import type { MailIdentity } from "./identities.ts";
import { sanitizeHtml, textToHtml } from "./sanitize.ts";

export const REPLY_MODES = ["reply", "replyAll", "forward"] as const;
export type ReplyMode = (typeof REPLY_MODES)[number];

export type AttachmentRef = {
  blobId: string;
  name: string;
  type: string;
  size: number;
};

export type Original = {
  id: string;
  subject: string;
  from: Recipient[];
  replyTo: Recipient[];
  to: Recipient[];
  cc: Recipient[];
  date: string | null;
  messageId: string | null;
  references: string[];
  html: string;
  attachments: AttachmentRef[];
};

const PROPERTIES = [
  "id",
  "subject",
  "from",
  "replyTo",
  "to",
  "cc",
  "sentAt",
  "receivedAt",
  "messageId",
  "references",
  "htmlBody",
  "textBody",
  "bodyValues",
  "attachments",
];

const MAX_BODY_BYTES = 262_144;
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export const people = (v: unknown): Recipient[] =>
  Array.isArray(v)
    ? v.flatMap((a) => {
        const o = a as Record<string, unknown> | null;
        const email = str(o?.email).trim();
        if (!isValidAddress(email)) return [];
        const name = str(o?.name).trim();
        return [name ? { name, email } : { email }];
      })
    : [];

export const ids = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string" && x !== "")
    : [];

/** The sanitized HTML body of a fetched email (text parts are escaped, never trusted as HTML). */
export function bodyHtml(email: JsonObject): string {
  const values = (email.bodyValues ?? {}) as Record<
    string,
    { value?: unknown }
  >;
  const parts = (list: unknown) =>
    Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
  const html = parts(email.htmlBody);
  const isHtml = html.some((p) => /^text\/html/i.test(str(p.type)));
  const chosen = isHtml ? html : parts(email.textBody);
  const joined = chosen
    .map((p) => str(values[str(p.partId)]?.value))
    .join(isHtml ? "" : "\n");
  return isHtml ? sanitizeHtml(joined) : textToHtml(joined);
}

export const attachmentRefs = (v: unknown): AttachmentRef[] =>
  (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).flatMap((a) =>
    str(a.blobId) === ""
      ? []
      : [
          {
            blobId: str(a.blobId),
            name: str(a.name) || "attachment",
            type: str(a.type) || "application/octet-stream",
            size: typeof a.size === "number" ? a.size : 0,
          },
        ],
  );

export async function fetchOriginal(
  admin: StalwartAdminClient,
  accountId: string,
  emailId: string,
): Promise<Original> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [emailId],
    properties: PROPERTIES,
    fetchHTMLBodyValues: true,
    fetchTextBodyValues: true,
    maxBodyValueBytes: MAX_BODY_BYTES,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  const email = (answer.list as JsonObject[])[0];
  if (!email) throw new HttpError(404, "Not found.");
  const messageIds = ids(email.messageId);
  return {
    id: emailId,
    subject: str(email.subject),
    from: people(email.from),
    replyTo: people(email.replyTo),
    to: people(email.to),
    cc: people(email.cc),
    date: str(email.sentAt) || str(email.receivedAt) || null,
    messageId: messageIds[0] ?? null,
    references: ids(email.references),
    html: bodyHtml(email),
    attachments: attachmentRefs(email.attachments),
  };
}

const PREFIX = /^\s*(re|tr|fwd?)\s*:\s*/i;

/** "Re: x" for a reply and "Tr: x" for a forward; a prefix already there is not repeated. */
export function prefixedSubject(subject: string, mode: ReplyMode): string {
  const wanted = mode === "forward" ? "Tr" : "Re";
  const bare = subject.replace(PREFIX, "").trim();
  const kept = mode === "forward" ? /^\s*(tr|fwd?)\s*:/i : /^\s*re\s*:/i;
  return kept.test(subject) ? subject.trim() : `${wanted}: ${bare}`;
}

/** Threading headers of a message that answers `original` (messageId and references, in order). */
export function threadingHeaders(original: Original): {
  inReplyTo: string[];
  references: string[];
} {
  const references = [
    ...original.references,
    ...(original.messageId ? [original.messageId] : []),
  ];
  return {
    inReplyTo: original.messageId ? [original.messageId] : [],
    references: [...new Set(references)],
  };
}

export type Prefill = {
  mode: ReplyMode;
  identityId: string | null;
  to: Recipient[];
  cc: Recipient[];
  subject: string;
  /** Sanitized HTML of the original, for the composer to quote under its own heading. */
  quoteHtml: string;
  quoteAuthor: string;
  quoteDate: string | null;
  attachments: AttachmentRef[];
};

const sameAddress = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

/**
 * What the composer fills for a reply, a reply to all or a forward. Our own
 * addresses (every identity) never appear as recipients of a reply. The sender
 * proposed is the identity the message was addressed to, else the first.
 */
export function prefill(
  original: Original,
  mode: ReplyMode,
  identities: readonly MailIdentity[],
): Prefill {
  const mine = (email: string) =>
    identities.some((i) => sameAddress(i.email, email));
  const author = original.replyTo[0] ?? original.from[0];
  const dedupe = (list: Recipient[]): Recipient[] => {
    const seen = new Set<string>();
    return list.filter((r) => {
      const key = r.email.toLowerCase();
      if (seen.has(key) || mine(r.email)) return false;
      seen.add(key);
      return true;
    });
  };
  let to: Recipient[] = [];
  let cc: Recipient[] = [];
  if (mode === "reply") {
    // Answering a message we sent ourselves goes to its recipients.
    to = author && !mine(author.email) ? [author] : dedupe(original.to);
  } else if (mode === "replyAll") {
    to = dedupe(author ? [author, ...original.to] : original.to);
    const taken = new Set(to.map((r) => r.email.toLowerCase()));
    cc = dedupe(original.cc).filter((r) => !taken.has(r.email.toLowerCase()));
  }
  const addressedTo = identities.find((i) =>
    [...original.to, ...original.cc].some((r) => sameAddress(r.email, i.email)),
  );
  const sender = original.from[0];
  return {
    mode,
    identityId: (addressedTo ?? identities[0])?.id ?? null,
    to,
    cc,
    subject: prefixedSubject(original.subject, mode),
    quoteHtml: original.html,
    quoteAuthor: sender ? sender.name || sender.email : "",
    quoteDate: original.date,
    attachments: mode === "forward" ? original.attachments : [],
  };
}
