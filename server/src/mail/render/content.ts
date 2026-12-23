// One message, ready to show: headers, a sanitized body document, attachment
// list. Read with the administration client for the target account (the caller
// is authorized for it by the guard's `own-account` policy).

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import type { JsonObject } from "../../stalwart/client.ts";
import { JmapHttpError, JmapProtocolError } from "../../stalwart/errors.ts";
import { downloadBlob } from "../jmap/email.ts";
import { buildDocument } from "./document.ts";
import { sanitizeOrPlain } from "./plainFallback.ts";
import { referencedCids, textToHtml } from "./sanitize.ts";

const CONTENT_PROPERTIES = [
  "id",
  "threadId",
  "from",
  "to",
  "cc",
  "replyTo",
  "subject",
  "receivedAt",
  "htmlBody",
  "textBody",
  "attachments",
  "bodyValues",
];

/** Bytes of body text read from Stalwart and of HTML given to the sanitizer. */
const MAX_BODY_BYTES = 2_000_000;
/** Inline images turned into `data:` URIs: per image and per message. */
const MAX_INLINE_IMAGE_BYTES = 1_000_000;
const MAX_INLINE_TOTAL_BYTES = 4_000_000;
const INLINE_TYPES = /^image\/(png|jpeg|gif|webp)$/i;
/** Shown to the reader instead of a blank page. */
const NO_TEXT_NOTICE = "Ce message ne contient aucun texte affichable.";

type Part = {
  partId?: unknown;
  blobId?: unknown;
  type?: unknown;
  name?: unknown;
  size?: unknown;
  cid?: unknown;
  disposition?: unknown;
};

const isObject = (v: unknown): v is JsonObject =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const parts = (v: unknown): Part[] =>
  Array.isArray(v) ? v.filter(isObject) : [];
const addresses = (v: unknown) =>
  Array.isArray(v)
    ? v.filter(isObject).map((a) => ({
        name: typeof a.name === "string" ? a.name : null,
        email: str(a.email),
      }))
    : [];

export type MessageContent = {
  id: string;
  threadId: string | null;
  subject: string;
  from: { name: string | null; email: string }[];
  to: { name: string | null; email: string }[];
  cc: { name: string | null; email: string }[];
  replyTo: { name: string | null; email: string }[];
  receivedAt: string | null;
  /** Complete HTML document for a sandboxed frame; carries its own CSP. */
  document: string;
  /** Plain-text version of the body (empty when the message has none). */
  text: string;
  /** Remote images in the body: replaced by markers unless `imagesShown`. */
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

export async function getMessageContent(
  admin: StalwartAdminClient,
  accountId: string,
  messageId: string,
  options: { showImages: boolean },
): Promise<MessageContent | undefined> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [messageId],
    properties: CONTENT_PROPERTIES,
    fetchTextBodyValues: true,
    fetchHTMLBodyValues: true,
    maxBodyValueBytes: MAX_BODY_BYTES,
  });
  if (!Array.isArray(answer.list)) {
    throw new JmapProtocolError("Invalid JMAP answer: Email/get list");
  }
  const email = answer.list.find(isObject);
  if (!email) return undefined;

  const values = isObject(email.bodyValues) ? email.bodyValues : {};
  const valueOf = (part: Part): string => {
    const v = values[str(part.partId)];
    return isObject(v) ? str(v.value).slice(0, MAX_BODY_BYTES) : "";
  };
  const htmlParts = parts(email.htmlBody);
  const textParts = parts(email.textBody);
  const attachments = parts(email.attachments);
  const text = textParts.map(valueOf).join("\n").trim();

  const rawHtml = htmlParts
    .filter((p) => /^text\/html$/i.test(str(p.type)))
    .map(valueOf)
    .join("\n");

  let bodyHtml: string;
  let css = "";
  let remoteImages = 0;
  let shownImages = 0;
  if (rawHtml !== "") {
    const inlineImages = await inlineImagesFor(
      admin,
      accountId,
      attachments,
      rawHtml,
    );
    // Without a text/plain part, `textBody` lists the HTML one (RFC 8621).
    const plain = textParts
      .filter((p) => !/^text\/html$/i.test(str(p.type)))
      .map(valueOf)
      .join("\n")
      .trim();
    const clean = sanitizeOrPlain(rawHtml, plain, {
      allowRemoteImages: options.showImages,
      inlineImages,
    });
    bodyHtml = clean.html || textToHtml(NO_TEXT_NOTICE);
    css = clean.css;
    remoteImages = clean.remoteImages + clean.shownImages;
    shownImages = clean.shownImages;
  } else {
    bodyHtml = textToHtml(text);
  }

  return {
    id: str(email.id),
    threadId: typeof email.threadId === "string" ? email.threadId : null,
    subject: str(email.subject),
    from: addresses(email.from),
    to: addresses(email.to),
    cc: addresses(email.cc),
    replyTo: addresses(email.replyTo),
    receivedAt: typeof email.receivedAt === "string" ? email.receivedAt : null,
    document: buildDocument(bodyHtml, {
      allowRemoteImages: options.showImages && shownImages > 0,
      css,
    }),
    text,
    remoteImages,
    imagesShown: shownImages > 0,
    attachments: attachments
      .filter((p) => str(p.blobId) !== "")
      .map((p) => ({
        blobId: str(p.blobId),
        name: str(p.name) || "attachment",
        type: str(p.type) || "application/octet-stream",
        size: typeof p.size === "number" ? p.size : 0,
        inline: str(p.cid) !== "" && str(p.disposition) === "inline",
      })),
  };
}

/** `data:` URIs for the inline images the body points at with `cid:`. */
async function inlineImagesFor(
  admin: StalwartAdminClient,
  accountId: string,
  attachments: Part[],
  html: string,
): Promise<Map<string, string>> {
  const wanted = referencedCids(html);
  const out = new Map<string, string>();
  if (wanted.size === 0) return out;
  let total = 0;
  for (const part of attachments) {
    const cid = str(part.cid).replace(/^<|>$/g, "");
    const type = str(part.type).split(";")[0]?.trim() ?? "";
    const size = typeof part.size === "number" ? part.size : 0;
    if (!wanted.has(cid) || !INLINE_TYPES.test(type)) continue;
    if (size > MAX_INLINE_IMAGE_BYTES) continue;
    if (total + size > MAX_INLINE_TOTAL_BYTES) break;
    let blob;
    try {
      blob = await downloadBlob(admin, accountId, str(part.blobId));
    } catch (error) {
      // A missing inline image only leaves its marker; any other failure stands.
      if (error instanceof JmapHttpError && error.status === 404) continue;
      throw error;
    }
    if (blob.bytes.byteLength > MAX_INLINE_IMAGE_BYTES) continue;
    total += blob.bytes.byteLength;
    out.set(
      cid,
      `data:${type.toLowerCase()};base64,${Buffer.from(blob.bytes).toString("base64")}`,
    );
  }
  return out;
}

/** Emails of one thread, oldest first, in the list shape. */
export async function getThreadEmailIds(
  admin: StalwartAdminClient,
  accountId: string,
  threadId: string,
): Promise<string[] | undefined> {
  const answer = await admin.mail("Thread/get", { accountId, ids: [threadId] });
  if (Array.isArray(answer.notFound) && answer.notFound.includes(threadId)) {
    return undefined;
  }
  const thread = Array.isArray(answer.list)
    ? answer.list.find(isObject)
    : undefined;
  if (!thread) return undefined;
  if (
    !Array.isArray(thread.emailIds) ||
    thread.emailIds.some((id) => typeof id !== "string")
  ) {
    throw new JmapProtocolError("Invalid JMAP answer: Thread/get emailIds");
  }
  return thread.emailIds as string[];
}
