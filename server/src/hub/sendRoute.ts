import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { actorOf, errors, viaStalwart } from "../mail/routes/mailboxes.ts";
import { MAX_ATTACHMENTS, type ComposeLimits } from "../mail/submit/send.ts";
import { actorOf as auditActorOf } from "../security/index.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { composeContext } from "./composeContext.ts";
import { createHubSender, SendRateLimited } from "./send.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

/**
 * No `from`, no `to`, no `cc`, no `bcc`: the sender is an identity of the
 * caller's mailbox and the recipient is one address of the contact.
 */
const attachmentRef = z
  .object({
    blobId: idSchema,
    name: z.string().max(255),
    type: z.string().max(127),
    size: z.number().int().min(0),
  })
  .strict();

const bodySchema = z
  .object({
    identityId: idSchema,
    addressId: z
      .string()
      .min(3)
      .max(254)
      .describe("The address_norm of one of the contact's addresses"),
    html: z.string().min(1).max(200_000),
    subject: z
      .string()
      .max(998)
      .optional()
      .describe("The subject as edited; absent means Re: of the last message"),
    attachments: z.array(attachmentRef).max(MAX_ATTACHMENTS).optional(),
    draftId: idSchema
      .optional()
      .describe("The caller's own draft this message replaces"),
    replyToEmailId: idSchema
      .optional()
      .describe("A recent message with this contact to thread the reply on"),
    idempotencyKey: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid idempotency key"),
  })
  .strict();

const contextSchema = z.object({
  addresses: z.array(
    z.object({
      address: z.string(),
      kind: z.string(),
      isPrimary: z.boolean(),
      lastAt: z.number().nullable(),
    }),
  ),
  subject: z.string(),
  replyToEmailId: z.string().nullable(),
});

const ackSchema = z.object({ emailId: z.string(), replayed: z.boolean() });

/** Send from the hub to one of the contact's addresses (guard policy `session`: a UI session only). */
export async function hubSendRoutes(
  app: FastifyInstance,
  { db, limits, now }: { db: Db; limits: ComposeLimits; now: () => number },
): Promise<void> {
  applyPolicy(app, "session-or-oauth");
  const sender = createHubSender({ db, limits, now });
  const r = app.withTypeProvider<ZodTypeProvider>();
  const userOf = (subject: string) => {
    const user = db
      .prepare("select id, email from users where stalwart_account_id = ?")
      .get(subject) as { id: number; email: string } | undefined;
    if (!user) throw new HttpError(403, "This route needs a session.");
    return user;
  };

  r.get(
    "/api/contacts/:id/compose-context",
    {
      schema: {
        tags: ["contacts"],
        summary:
          "The contact's addresses (last used first) and the subject of the last exchange, for the hub composer",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        response: { 200: contextSchema, ...errors },
      },
    },
    async (request) =>
      composeContext(
        db,
        userOf(actorOf(request).subject).id,
        request.params.id,
      ),
  );

  r.post(
    "/api/contacts/:id/messages",
    {
      schema: {
        tags: ["contacts"],
        summary:
          "Send a message from one of the caller's identities to one of the contact's addresses; threaded on the last exchanged message, replay-safe with the idempotency key",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        body: bodySchema,
        response: {
          200: ackSchema,
          ...errors,
          409: errorBodySchema,
          413: errorBodySchema,
        },
      },
    },
    async (request, reply) => {
      const actor = actorOf(request);
      const user = userOf(actor.subject);
      try {
        return await viaStalwart(() =>
          sender({
            admin: stalwartAs(actor),
            accountId: actor.subject,
            user,
            auditActor: auditActorOf(request),
            contactId: request.params.id,
            body: request.body,
            log: request.log,
          }),
        );
      } catch (error) {
        if (error instanceof SendRateLimited) {
          void reply.header("retry-after", String(error.retryAfterSeconds));
        }
        throw error;
      }
    },
  );
}
