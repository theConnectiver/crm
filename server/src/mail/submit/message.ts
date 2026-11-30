// Build the JMAP Email a draft or a sent message is stored as: HTML and text
// alternatives, attachments by blob id, threading headers. The sender comes
// from an identity of the account, never from the caller.

import type { JsonObject } from "../../stalwart/client.ts";
import { MAX_BLOB_BYTES } from "../jmap/email.ts";
import { safeFileName } from "../routes/messages.ts";
import type { Recipient, Recipients } from "./addresses.ts";
import type { MailIdentity } from "./identities.ts";
import type { AttachmentRef } from "./original.ts";
import { htmlToText, sanitizeHtml, withSignature } from "./sanitize.ts";

export { MAX_BLOB_BYTES };

const MEDIA_TYPE =
  /^[a-z0-9][a-z0-9!#$&^_.+-]{0,60}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,60}$/i;

export type MessageInput = {
  identity: MailIdentity;
  recipients: Recipients;
  subject: string;
  html: string;
  attachments: readonly AttachmentRef[];
  inReplyTo: readonly string[];
  references: readonly string[];
};

const address = (r: Recipient): JsonObject => ({
  name: r.name ?? null,
  email: r.email,
});

/** The sanitized body with the identity's signature (added once). */
export function finalHtml(html: string, identity: MailIdentity): string {
  return withSignature(sanitizeHtml(html), identity.signatureHtml);
}

/**
 * The Email object to create. `includeBcc` is true for a draft (the owner
 * reopens it with its Bcc) and false for the message that is sent: a Bcc
 * header must never reach a recipient, so the blind copies travel in the
 * submission envelope only.
 */
export function buildEmail(
  input: MessageInput,
  mailboxId: string,
  includeBcc: boolean,
  now: Date = new Date(),
): JsonObject {
  const html = finalHtml(input.html, input.identity);
  const alternative: JsonObject = {
    type: "multipart/alternative",
    subParts: [
      { partId: "text", type: "text/plain" },
      { partId: "html", type: "text/html" },
    ],
  };
  const files = input.attachments.map((a) => ({
    blobId: a.blobId,
    type: MEDIA_TYPE.test(a.type)
      ? a.type.toLowerCase()
      : "application/octet-stream",
    name: safeFileName(a.name),
    disposition: "attachment",
  }));
  const email: JsonObject = {
    mailboxIds: { [mailboxId]: true },
    keywords: { $draft: true, $seen: true },
    from: [
      address({
        name: input.identity.name || undefined,
        email: input.identity.email,
      }),
    ],
    to: input.recipients.to.map(address),
    cc: input.recipients.cc.map(address),
    subject: input.subject,
    sentAt: now.toISOString(),
    bodyStructure:
      files.length > 0
        ? { type: "multipart/mixed", subParts: [alternative, ...files] }
        : alternative,
    bodyValues: {
      text: { value: htmlToText(html) },
      html: { value: html },
    },
  };
  if (includeBcc) email.bcc = input.recipients.bcc.map(address);
  if (input.inReplyTo.length > 0) email.inReplyTo = [...input.inReplyTo];
  if (input.references.length > 0) email.references = [...input.references];
  return email;
}
