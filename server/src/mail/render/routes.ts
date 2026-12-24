import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { HttpError } from "../../errors.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { getEmails, MAX_PAGE } from "../jmap/email.ts";
import {
  accountIdSchema,
  actorOf,
  errors,
  viaStalwart,
} from "../routes/mailboxes.ts";
import { randomBytes } from "node:crypto";
import { frameDocument, responseContentSecurityPolicy } from "./document.ts";
import { dropIndexedMessage } from "../feed/validateOnOpen.ts";
import { getMessageContent, getThreadEmailIds } from "./content.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

const addressSchema = z.object({
  name: z.string().nullable(),
  email: z.string(),
});

const contentSchema = z.object({
  id: z.string(),
  threadId: z.string().nullable(),
  subject: z.string(),
  from: z.array(addressSchema),
  to: z.array(addressSchema),
  cc: z.array(addressSchema),
  replyTo: z.array(addressSchema),
  receivedAt: z.string().nullable(),
  document: z
    .string()
    .describe(
      "Sanitized HTML document with its own CSP (same bytes as the `render` route); the reader frames the `render` route with `sandbox` (`allow-scripts` for the height reporter only, never `allow-same-origin`)",
    ),
  text: z.string().describe("Plain-text body"),
  remoteImages: z.number().describe("Remote images found in the body"),
  imagesShown: z.boolean(),
  attachments: z.array(
    z.object({
      blobId: z.string(),
      name: z.string(),
      type: z.string(),
      size: z.number(),
      inline: z.boolean(),
    }),
  ),
});

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Safe reading of one message and its thread (guard policy `own-account`). */
export async function readerRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  r.get(
    "/api/mail/accounts/:accountId/messages/:messageId/content",
    {
      schema: {
        tags,
        summary:
          "Read one message: headers, sanitized HTML document (no script, no remote image unless `images=true`), text body, attachment list",
        params: z.object({ accountId: accountIdSchema, messageId: idSchema }),
        querystring: z.object({
          images: z
            .enum(["true", "false"])
            .default("false")
            .describe("Load the remote images of this message only"),
        }),
        response: { 200: contentSchema, ...errors },
      },
    },
    async (request, reply) => {
      const { accountId, messageId } = request.params;
      const content = await viaStalwart(() =>
        getMessageContent(stalwartAs(actorOf(request)), accountId, messageId, {
          showImages: request.query.images === "true",
        }),
      );
      if (!content) {
        dropIndexedMessage(db, accountId, messageId);
        throw new HttpError(404, "Not found.");
      }
      return reply.header("cache-control", "private, no-store").send(content);
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/messages/:messageId/render",
    {
      schema: {
        tags,
        summary:
          "The sanitized body of one message as an HTML document with its own strict CSP, to frame in a sandboxed iframe (`src`). No mail script (one nonce-bound height reporter); remote images only with `images=true`",
        params: z.object({ accountId: accountIdSchema, messageId: idSchema }),
        querystring: z.object({
          images: z
            .enum(["true", "false"])
            .default("false")
            .describe("Load the remote images of this message only"),
          quote: z
            .enum(["show", "hide"])
            .default("show")
            .describe("`hide` folds the quoted history out of the page"),
        }),
        response: { ...errors },
      },
    },
    async (request, reply) => {
      const { accountId, messageId } = request.params;
      const showImages = request.query.images === "true";
      const content = await viaStalwart(() =>
        getMessageContent(stalwartAs(actorOf(request)), accountId, messageId, {
          showImages,
        }),
      );
      if (!content) {
        dropIndexedMessage(db, accountId, messageId);
        throw new HttpError(404, "Not found.");
      }
      // Per-response nonce: the only script allowed is the server's height
      // reporter; the frame stays an opaque origin (no allow-same-origin).
      const nonce = randomBytes(16).toString("base64url");
      return (
        reply
          .header("content-type", "text/html; charset=utf-8")
          .header(
            "content-security-policy",
            responseContentSecurityPolicy(
              showImages && content.imagesShown,
              nonce,
            ),
          )
          .header("x-content-type-options", "nosniff")
          // The only route the app frames: the app's own pages may, nobody else.
          .header("x-frame-options", "SAMEORIGIN")
          .header("referrer-policy", "no-referrer")
          .header("cache-control", "private, no-store")
          .send(
            frameDocument(content.document, nonce, {
              hideQuote: request.query.quote === "hide",
            }) as never,
          )
      );
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/threads/:threadId",
    {
      schema: {
        tags,
        summary:
          "Messages of one thread, oldest first (no body: read each with `content`)",
        params: z.object({ accountId: accountIdSchema, threadId: idSchema }),
        response: {
          200: z.object({
            threadId: z.string(),
            items: z.array(
              z.object({
                id: z.string(),
                from: z.array(addressSchema),
                subject: z.string(),
                preview: z.string(),
                receivedAt: z.string().nullable(),
                keywords: z.record(z.string(), z.boolean()),
                hasAttachment: z.boolean(),
              }),
            ),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { accountId, threadId } = request.params;
      const admin = stalwartAs(actorOf(request));
      return viaStalwart(async () => {
        const ids = await getThreadEmailIds(admin, accountId, threadId);
        if (!ids) throw new HttpError(404, "Not found.");
        // Thread/get spans every mailbox (Sent included); fetch in pages so a
        // long thread is never silently cut at MAX_PAGE.
        const rows: Awaited<ReturnType<typeof getEmails>> = [];
        for (let at = 0; at < ids.length; at += MAX_PAGE) {
          rows.push(
            ...(await getEmails(
              admin,
              accountId,
              ids.slice(at, at + MAX_PAGE),
            )),
          );
        }
        const items = rows
          .map((e) => ({
            id: str(e.id),
            from: Array.isArray(e.from)
              ? (e.from as Record<string, unknown>[]).map((a) => ({
                  name: typeof a.name === "string" ? a.name : null,
                  email: str(a.email),
                }))
              : [],
            subject: str(e.subject),
            preview: str(e.preview),
            receivedAt: typeof e.receivedAt === "string" ? e.receivedAt : null,
            keywords: Object.fromEntries(
              Object.entries((e.keywords ?? {}) as Record<string, unknown>).map(
                ([k, v]) => [k, v === true],
              ),
            ),
            hasAttachment: e.hasAttachment === true,
          }))
          .sort((x, y) =>
            (x.receivedAt ?? "").localeCompare(y.receivedAt ?? ""),
          );
        return { threadId, items };
      });
    },
  );
}
