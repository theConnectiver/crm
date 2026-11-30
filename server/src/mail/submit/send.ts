// Drafts and sending over JMAP. A draft is an Email in the Drafts folder
// (keyword `$draft`); sending creates the message there, submits it with
// `EmailSubmission/set` and `onSuccessUpdateEmail` moves it to Sent. The
// account is the one of the URL; the sender is one of its identities.

import type { StalwartAdminClient } from "../../stalwart/admin/index.ts";
import { parseSetFailures, type JsonObject } from "../../stalwart/client.ts";
import { JmapProtocolError, type SetFailure } from "../../stalwart/errors.ts";
import { HttpError } from "../../errors.ts";
import { failureToHttpError } from "../jmap/set.ts";
import { listMailboxes } from "../jmap/mailbox.ts";
import {
  assertHeaderText,
  checkRecipients,
  recipientCount,
  type Recipient,
  type Recipients,
} from "./addresses.ts";
import {
  requireIdentity,
  listIdentities,
  type MailIdentity,
} from "./identities.ts";
import { buildEmail } from "./message.ts";
import {
  attachmentRefs,
  bodyHtml,
  fetchOriginal,
  ids,
  people,
  threadingHeaders,
  type AttachmentRef,
  type ReplyMode,
} from "./original.ts";

export type ComposeLimits = {
  attachmentMaxBytes: number;
  maxRecipients: number;
};

export type ComposeInput = {
  identityId: string;
  to: Recipient[];
  cc: Recipient[];
  bcc: Recipient[];
  subject: string;
  html: string;
  attachments: AttachmentRef[];
  reply?: { emailId: string; mode: ReplyMode } | undefined;
  draftId?: string | undefined;
};

export const MAX_ATTACHMENTS = 20;

export const attachmentTooLarge = (limit: number) =>
  new HttpError(
    413,
    `Attachment larger than ${Math.floor(limit / (1024 * 1024))} MB.`,
  );

type Prepared = {
  identity: MailIdentity;
  recipients: Recipients;
  inReplyTo: string[];
  references: string[];
};

async function folders(admin: StalwartAdminClient, accountId: string) {
  const boxes = await listMailboxes(admin, accountId);
  return {
    drafts: boxes.find((b) => b.role === "drafts")?.id,
    sent: boxes.find((b) => b.role === "sent")?.id,
  };
}

const need = (id: string | undefined, name: string): string => {
  if (id === undefined) {
    throw new HttpError(409, `This mailbox has no ${name} folder.`);
  }
  return id;
};

/** Create one email and return its id; a refusal becomes an HTTP error. */
async function createEmail(
  admin: StalwartAdminClient,
  accountId: string,
  email: JsonObject,
  attachmentMaxBytes: number,
): Promise<string> {
  const answer = await admin.mail("Email/set", {
    accountId,
    create: { m: email },
  });
  const failure = parseSetFailures(answer.notCreated).m;
  if (failure) throw createFailure(failure);
  const created = (
    answer.created as Record<string, { id?: unknown }> | undefined
  )?.m;
  if (!created || typeof created.id !== "string") {
    throw new JmapProtocolError("Invalid JMAP answer: Email/set created");
  }
  await assertRealAttachmentTotal(
    admin,
    accountId,
    created.id,
    attachmentMaxBytes,
  );
  return created.id;
}

/**
 * The attachment total is measured on the stored message (sizes Stalwart
 * computed from the blobs), never on the sizes the browser declared: a message
 * over the limit is destroyed and refused.
 */
async function assertRealAttachmentTotal(
  admin: StalwartAdminClient,
  accountId: string,
  emailId: string,
  limit: number,
): Promise<void> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [emailId],
    properties: ["attachments"],
  });
  const email = Array.isArray(answer.list)
    ? (answer.list as JsonObject[])[0]
    : undefined;
  const parts = Array.isArray(email?.attachments)
    ? (email.attachments as { size?: unknown }[])
    : [];
  const total = parts.reduce(
    (sum, p) => sum + (typeof p.size === "number" ? p.size : 0),
    0,
  );
  if (total > limit) {
    await destroyEmails(admin, accountId, [emailId]).catch(() => undefined);
    throw attachmentTooLarge(limit);
  }
}

function createFailure(failure: SetFailure): HttpError {
  if (failure.type === "blobNotFound") {
    return new HttpError(400, "An attachment is no longer available.");
  }
  if (failure.type === "tooLarge" || failure.type === "overQuota") {
    return new HttpError(413, "The message is too large.");
  }
  return failureToHttpError(failure);
}

async function destroyEmails(
  admin: StalwartAdminClient,
  accountId: string,
  emailIds: readonly string[],
): Promise<void> {
  if (emailIds.length === 0) return;
  await admin.mail("Email/set", { accountId, destroy: emailIds });
}

/** The email must be a draft of this account (in Drafts, `$draft`), or it is "not found". */
async function ownDraft(
  admin: StalwartAdminClient,
  accountId: string,
  draftsId: string,
  emailId: string,
  properties: readonly string[],
  extra: JsonObject = {},
): Promise<JsonObject> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [emailId],
    properties: ["id", "mailboxIds", "keywords", ...properties],
    ...extra,
  });
  const email = Array.isArray(answer.list)
    ? (answer.list as JsonObject[])[0]
    : undefined;
  const inDrafts =
    (email?.mailboxIds as Record<string, boolean> | undefined)?.[draftsId] ===
    true;
  const isDraft =
    (email?.keywords as Record<string, boolean> | undefined)?.$draft === true;
  if (!email || !inDrafts || !isDraft) throw new HttpError(404, "Not found.");
  return email;
}

async function prepare(
  admin: StalwartAdminClient,
  accountId: string,
  input: ComposeInput,
  limits: ComposeLimits,
  draftsId: string,
): Promise<Prepared> {
  assertHeaderText(input.subject, "The subject");
  const identity = await requireIdentity(admin, accountId, input.identityId);
  const recipients = checkRecipients(input, limits.maxRecipients);
  // Early refusal from the declared sizes (a courtesy); the authoritative
  // total is measured on the stored message in `createEmail`.
  const total = input.attachments.reduce((sum, a) => sum + a.size, 0);
  if (input.attachments.length > MAX_ATTACHMENTS) {
    throw new HttpError(
      400,
      `At most ${MAX_ATTACHMENTS} attachments per message.`,
    );
  }
  if (total > limits.attachmentMaxBytes) {
    throw attachmentTooLarge(limits.attachmentMaxBytes);
  }
  let threading = { inReplyTo: [] as string[], references: [] as string[] };
  if (input.reply) {
    const original = await fetchOriginal(admin, accountId, input.reply.emailId);
    const headers = threadingHeaders(original);
    // A forward is not an answer: it is linked by References only.
    threading =
      input.reply.mode === "forward"
        ? { inReplyTo: [], references: headers.references }
        : headers;
  } else if (input.draftId) {
    // A reopened draft keeps the threading it was saved with.
    const draft = await ownDraft(admin, accountId, draftsId, input.draftId, [
      "inReplyTo",
      "references",
    ]);
    threading = {
      inReplyTo: ids(draft.inReplyTo),
      references: ids(draft.references),
    };
  }
  return { identity, recipients, ...threading };
}

const toMessage = (input: ComposeInput, p: Prepared) => ({
  identity: p.identity,
  recipients: p.recipients,
  subject: input.subject,
  html: input.html,
  attachments: input.attachments,
  inReplyTo: p.inReplyTo,
  references: p.references,
});

/** Save a draft (a new one, or the new version of `draftId`); returns its id. */
export async function saveDraft(
  admin: StalwartAdminClient,
  accountId: string,
  input: ComposeInput,
  limits: ComposeLimits,
): Promise<{ id: string }> {
  const draftsId = need((await folders(admin, accountId)).drafts, "Drafts");
  if (input.draftId) {
    await ownDraft(admin, accountId, draftsId, input.draftId, []);
  }
  const prepared = await prepare(admin, accountId, input, limits, draftsId);
  const id = await createEmail(
    admin,
    accountId,
    buildEmail(toMessage(input, prepared), draftsId, true),
    limits.attachmentMaxBytes,
  );
  // The new version exists: the old one can go.
  if (input.draftId) await destroyEmails(admin, accountId, [input.draftId]);
  return { id };
}

const SUBMISSION_FAILURES: Record<string, [number, string]> = {
  forbiddenFrom: [403, "You cannot send from this address."],
  forbiddenToSend: [403, "This account cannot send mail."],
  tooManyRecipients: [400, "Too many recipients."],
  invalidEmail: [400, "The message cannot be sent."],
};

/** The part of the request logger a send needs (pino-compatible). */
export type SendLog = { error(fields: object, message: string): void };

export type SendResult = { id: string; submissionId: string };

export async function sendMessage(
  admin: StalwartAdminClient,
  accountId: string,
  input: ComposeInput,
  limits: ComposeLimits,
  log: SendLog = { error: () => undefined },
): Promise<SendResult> {
  const { drafts, sent } = await folders(admin, accountId);
  const draftsId = need(drafts, "Drafts");
  const sentId = need(sent, "Sent");
  const prepared = await prepare(admin, accountId, input, limits, draftsId);
  if (recipientCount(prepared.recipients) === 0) {
    throw new HttpError(400, "Add at least one recipient.");
  }
  if (input.draftId) {
    await ownDraft(admin, accountId, draftsId, input.draftId, []);
  }
  // No Bcc in the stored message: the blind copies travel in the envelope.
  const emailId = await createEmail(
    admin,
    accountId,
    buildEmail(toMessage(input, prepared), draftsId, false),
    limits.attachmentMaxBytes,
  );
  const everyone = [
    ...prepared.recipients.to,
    ...prepared.recipients.cc,
    ...prepared.recipients.bcc,
  ];
  let submissionId: string;
  try {
    const answer = await admin.submission("EmailSubmission/set", {
      accountId,
      create: {
        s: {
          identityId: prepared.identity.id,
          emailId,
          envelope: {
            mailFrom: { email: prepared.identity.email },
            rcptTo: everyone.map((r) => ({ email: r.email })),
          },
        },
      },
      onSuccessUpdateEmail: {
        "#s": {
          "keywords/$draft": null,
          [`mailboxIds/${draftsId}`]: null,
          [`mailboxIds/${sentId}`]: true,
        },
      },
    });
    const failure = parseSetFailures(answer.notCreated).s;
    if (failure) {
      const [status, message] = SUBMISSION_FAILURES[failure.type] ?? [
        422,
        failure.description ?? "The message could not be sent.",
      ];
      throw new HttpError(status, message);
    }
    const created = (
      answer.created as Record<string, { id?: unknown }> | undefined
    )?.s;
    if (!created || typeof created.id !== "string") {
      throw new JmapProtocolError("Invalid JMAP answer: EmailSubmission/set");
    }
    submissionId = created.id;
  } catch (error) {
    // Nothing was sent: drop the copy made for this attempt (the draft stays).
    await destroyEmails(admin, accountId, [emailId]).catch(() => undefined);
    throw error;
  }
  // The message has left: nothing below may turn this into an error (a retry
  // would send it twice). A failed step is logged without any secret.
  await afterSend(log, "ensureInSent", () =>
    ensureInSent(admin, accountId, emailId, draftsId, sentId),
  );
  await afterSend(log, "destroyDraft", () =>
    destroyEmails(admin, accountId, input.draftId ? [input.draftId] : []),
  );
  if (input.reply) {
    const reply = input.reply;
    await afterSend(log, "markAnswered", () =>
      markAnswered(admin, accountId, reply),
    );
  }
  return { id: emailId, submissionId };
}

/** A post-send step that must never fail the send: its error is logged (class only, no message text, no secret). */
async function afterSend(log: SendLog, step: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    log.error(
      { step, kind: error instanceof Error ? error.name : "unknown" },
      "post-send step failed; the message was sent",
    );
  }
}

/** The server applies `onSuccessUpdateEmail`; if it did not, do it here so Sent always holds the copy. */
async function ensureInSent(
  admin: StalwartAdminClient,
  accountId: string,
  emailId: string,
  draftsId: string,
  sentId: string,
): Promise<void> {
  const answer = await admin.mail("Email/get", {
    accountId,
    ids: [emailId],
    properties: ["mailboxIds"],
  });
  const email = Array.isArray(answer.list)
    ? (answer.list as JsonObject[])[0]
    : undefined;
  const boxes = (email?.mailboxIds ?? {}) as Record<string, boolean>;
  if (!email || (boxes[sentId] === true && boxes[draftsId] !== true)) return;
  await admin.mail("Email/set", {
    accountId,
    update: {
      [emailId]: {
        "keywords/$draft": null,
        [`mailboxIds/${draftsId}`]: null,
        [`mailboxIds/${sentId}`]: true,
      },
    },
  });
}

/** Flag the answered or forwarded message; a failure here never undoes a sent message. */
async function markAnswered(
  admin: StalwartAdminClient,
  accountId: string,
  reply: { emailId: string; mode: ReplyMode },
): Promise<void> {
  const keyword = reply.mode === "forward" ? "$forwarded" : "$answered";
  await admin
    .mail("Email/set", {
      accountId,
      update: { [reply.emailId]: { [`keywords/${keyword}`]: true } },
    })
    .catch(() => undefined);
}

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

/** A draft of the account, as the composer reopens it (sanitized body). */
export async function readDraft(
  admin: StalwartAdminClient,
  accountId: string,
  emailId: string,
): Promise<DraftView> {
  const draftsId = need((await folders(admin, accountId)).drafts, "Drafts");
  const email = await ownDraft(
    admin,
    accountId,
    draftsId,
    emailId,
    [
      "from",
      "to",
      "cc",
      "bcc",
      "subject",
      "htmlBody",
      "textBody",
      "bodyValues",
      "attachments",
    ],
    {
      fetchHTMLBodyValues: true,
      fetchTextBodyValues: true,
      maxBodyValueBytes: 262_144,
    },
  );
  const from = people(email.from)[0];
  const identity = (await listIdentities(admin, accountId)).find(
    (i) =>
      from !== undefined && i.email.toLowerCase() === from.email.toLowerCase(),
  );
  return {
    id: emailId,
    identityId: identity?.id ?? null,
    to: people(email.to),
    cc: people(email.cc),
    bcc: people(email.bcc),
    subject: typeof email.subject === "string" ? email.subject : "",
    html: bodyHtml(email),
    attachments: attachmentRefs(email.attachments),
  };
}
