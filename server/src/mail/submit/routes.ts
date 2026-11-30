import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { HttpError, errorBodySchema } from "../../errors.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { JmapProtocolError } from "../../stalwart/errors.ts";
import { listIdentities } from "./identities.ts";
import { fetchOriginal, prefill, REPLY_MODES } from "./original.ts";
import { MIN_QUERY, suggestRecipients } from "./recipients.ts";
import {
  MAX_ATTACHMENTS,
  attachmentTooLarge,
  readDraft,
  saveDraft,
  sendMessage,
  type ComposeLimits,
} from "./send.ts";
import {
  accountIdSchema,
  actorOf,
  errors,
  viaStalwart,
} from "../routes/mailboxes.ts";
import { safeFileName } from "../routes/messages.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const tooLarge = { 413: errorBodySchema };

const recipient = z
  .object({ name: z.string().max(200).optional(), email: z.string().max(320) })
  .strict();

const attachmentRef = z
  .object({
    blobId: idSchema,
    name: z.string().max(255),
    type: z.string().max(127),
    size: z.number().int().min(0),
  })
  .strict();

/**
 * The body of a draft or of a send. There is no `from`: the sender is the
 * identity named by `identityId`, checked against the account's identities.
 */
const composeBody = z
  .object({
    identityId: idSchema,
    to: z.array(recipient).max(500).default([]),
    cc: z.array(recipient).max(500).default([]),
    bcc: z.array(recipient).max(500).default([]),
    subject: z.string().max(998).default(""),
    html: z.string().max(2_000_000).default(""),
    attachments: z.array(attachmentRef).max(MAX_ATTACHMENTS).default([]),
    reply: z
      .object({ emailId: idSchema, mode: z.enum(REPLY_MODES) })
      .strict()
      .optional()
      .describe(
        "The message this one answers or forwards; the threading headers come from it",
      ),
    draftId: idSchema.optional().describe("The draft this message replaces"),
  })
  .strict();

const recipientOut = z.object({
  name: z.string().optional(),
  email: z.string(),
});
const attachmentOut = attachmentRef;

const identitiesOut = z.object({
  identities: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      signatureHtml: z.string(),
    }),
  ),
  limits: z.object({
    attachmentMaxBytes: z.number().int(),
    maxRecipients: z.number().int(),
    maxAttachments: z.number().int(),
  }),
});

const prefillOut = z.object({
  mode: z.enum(REPLY_MODES),
  identityId: z.string().nullable(),
  to: z.array(recipientOut),
  cc: z.array(recipientOut),
  subject: z.string(),
  quoteHtml: z.string(),
  quoteAuthor: z.string(),
  quoteDate: z.string().nullable(),
  attachments: z.array(attachmentOut),
});

const draftOut = z.object({
  id: z.string(),
  identityId: z.string().nullable(),
  to: z.array(recipientOut),
  cc: z.array(recipientOut),
  bcc: z.array(recipientOut),
  subject: z.string(),
  html: z.string(),
  attachments: z.array(attachmentOut),
});

export type SubmitOptions = { db: Db; limits: ComposeLimits };

/** Identities, drafts, send, reply context and recipient suggestions (guard policy `own-account`). */
export async function submitRoutes(
  app: FastifyInstance,
  { db, limits }: SubmitOptions,
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];
  const params = z.object({ accountId: accountIdSchema });

  r.get(
    "/api/mail/accounts/:accountId/identities",
    {
      schema: {
        tags,
        summary:
          "Addresses this mailbox may send from, with their signatures, and the composer limits",
        params,
        response: { 200: identitiesOut, ...errors },
      },
    },
    async (request) => {
      const identities = await viaStalwart(() =>
        listIdentities(stalwartAs(actorOf(request)), request.params.accountId),
      );
      return {
        identities,
        limits: { ...limits, maxAttachments: MAX_ATTACHMENTS },
      };
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/recipients",
    {
      schema: {
        tags,
        summary: `Contacts of the shared address book matching the typed letters (at least ${MIN_QUERY})`,
        params,
        querystring: z.object({ q: z.string().min(MIN_QUERY).max(100) }),
        response: {
          200: z.array(
            z.object({
              contactId: z.number().int(),
              name: z.string().optional(),
              email: z.string(),
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => suggestRecipients(db, request.query.q),
  );

  r.get(
    "/api/mail/accounts/:accountId/messages/:emailId/reply",
    {
      schema: {
        tags,
        summary:
          "What the composer fills to reply, reply to all or forward a message: recipients, Re:/Tr: subject, quote",
        params: z.object({ accountId: accountIdSchema, emailId: idSchema }),
        querystring: z.object({ mode: z.enum(REPLY_MODES) }),
        response: { 200: prefillOut, ...errors },
      },
    },
    async (request) => {
      const admin = stalwartAs(actorOf(request));
      const { accountId, emailId } = request.params;
      return viaStalwart(async () => {
        const [original, identities] = await Promise.all([
          fetchOriginal(admin, accountId, emailId),
          listIdentities(admin, accountId),
        ]);
        return prefill(original, request.query.mode, identities);
      });
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/drafts/:emailId",
    {
      schema: {
        tags,
        summary: "A draft of the mailbox, as the composer reopens it",
        params: z.object({ accountId: accountIdSchema, emailId: idSchema }),
        response: { 200: draftOut, ...errors },
      },
    },
    async (request) =>
      viaStalwart(() =>
        readDraft(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.params.emailId,
        ),
      ),
  );

  r.post(
    "/api/mail/accounts/:accountId/drafts",
    {
      schema: {
        tags,
        summary:
          "Save a draft in the Drafts folder (a new one, or the new version of `draftId`)",
        params,
        body: composeBody,
        response: { 200: z.object({ id: z.string() }), ...errors, ...tooLarge },
      },
    },
    async (request) =>
      viaStalwart(() =>
        saveDraft(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.body,
          limits,
        ),
      ),
  );

  r.post(
    "/api/mail/accounts/:accountId/send",
    {
      schema: {
        tags,
        summary:
          "Send a message from an identity of the mailbox; the copy goes to Sent. Blind copies are never shown to a recipient",
        params,
        body: composeBody,
        response: {
          200: z.object({ id: z.string(), submissionId: z.string() }),
          ...errors,
          ...tooLarge,
        },
      },
    },
    async (request) =>
      viaStalwart(() =>
        sendMessage(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.body,
          limits,
          request.log,
        ),
      ),
  );
}

/** What an upload answers: the blob to name in `attachments` of a draft or a send. */
const uploadOut = z.object({
  blobId: z.string(),
  name: z.string(),
  type: z.string(),
  size: z.number().int(),
});

async function readCapped(body: Readable, limit: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    const buffer = Buffer.from(chunk as Uint8Array);
    size += buffer.byteLength;
    if (size > limit) {
      body.destroy();
      throw attachmentTooLarge(limit);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Attachment upload: the body is the raw file (any content type), sent to the
 * account's blob store. Its own plugin because the raw-stream parser replaces
 * the JSON one for every route in its scope.
 */
export async function uploadRoutes(
  app: FastifyInstance,
  { limits }: { limits: ComposeLimits },
): Promise<void> {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", (_request, payload, done) =>
    done(null, payload),
  );
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/mail/accounts/:accountId/blobs",
    {
      // The limit is checked by the handler (a clear message); this only
      // keeps Fastify from refusing first with its own wording.
      bodyLimit: Math.max(limits.attachmentMaxBytes * 4, 1024 * 1024 * 100),
      schema: {
        tags: ["mail"],
        summary: `Upload an attachment: the body is the raw file, at most ${limits.attachmentMaxBytes} bytes (MAIL_ATTACHMENT_MAX_BYTES); the answer names the blob to attach`,
        params: z.object({ accountId: accountIdSchema }),
        querystring: z.object({ name: z.string().max(255).optional() }),
        body: z.unknown(),
        response: { 201: uploadOut, ...errors, ...tooLarge },
      },
    },
    async (request, reply) => {
      const body: unknown = request.body;
      if (!(body instanceof Readable)) {
        throw new HttpError(400, "A file body is required.");
      }
      const declared = Number(request.headers["content-length"]);
      if (declared > limits.attachmentMaxBytes) {
        void reply.header("connection", "close");
        throw attachmentTooLarge(limits.attachmentMaxBytes);
      }
      let bytes: Uint8Array;
      try {
        bytes = await readCapped(body, limits.attachmentMaxBytes);
      } catch (error) {
        if (error instanceof HttpError)
          void reply.header("connection", "close");
        throw error;
      }
      if (bytes.byteLength === 0)
        throw new HttpError(400, "The file is empty.");
      const type = String(request.headers["content-type"] ?? "")
        .split(";")[0]
        ?.trim();
      const stored = await viaStalwart(() =>
        stalwartAs(actorOf(request)).uploadBlob(
          request.params.accountId,
          bytes,
          type || "application/octet-stream",
        ),
      );
      if (stored.blobId === "") throw new JmapProtocolError("empty blob id");
      return reply.status(201).send({
        blobId: stored.blobId,
        name: safeFileName(request.query.name),
        type: stored.type,
        size: stored.size,
      });
    },
  );
}
