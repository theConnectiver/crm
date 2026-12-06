// Mail links API (INT-9, PRD 15 I5). Policy `own-account`: a session, and the
// account in the URL must be the user's own. Rows are also scoped to the user,
// so another user's link answers 404, the same as a missing one. A link is only
// stored for a message of the caller's own mailbox and for a record that exists
// (INT-9b): records are shared, so existence is the whole record check.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { errorBodySchema, HttpError } from "../../errors.ts";
import { actorOf } from "../../auth/guard.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { getEmails } from "../jmap/email.ts";
import { mailScope } from "../index/mailScope.ts";
import {
  accountIdSchema,
  actorOf as stalwartActorOf,
} from "../routes/mailboxes.ts";
import {
  createLink,
  deleteLink,
  ENTITY_TYPES,
  entityExists,
  listByEntity,
  listByMessage,
} from "./links.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const entityType = z.enum(ENTITY_TYPES);

const linkOut = z.object({
  id: z.number(),
  account_id: z.string(),
  message_id: z.string(),
  thread_id: z.string().nullable(),
  entity_type: entityType,
  entity_id: z.number(),
  created_at: z.string(),
});

const createBody = z
  .object({
    messageId: idSchema,
    threadId: idSchema.nullish(),
    entityType,
    entityId: z.number().int().positive(),
  })
  .strict();

/**
 * Index lag: a message opened before the feed indexed it is still the user's.
 * One Email/get on the route's account (already authorized by the own-account
 * policy); any miss or error counts as not found.
 */
async function inMailbox(
  actor: Parameters<typeof stalwartAs>[0],
  accountId: string,
  messageId: string,
): Promise<boolean> {
  try {
    const rows = await getEmails(
      stalwartAs(actor),
      accountId,
      [messageId],
      ["id"],
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function mailLinksRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  const userIdOf = (request: {
    principal?: { kind: string; email?: string };
  }) => {
    const p = request.principal;
    const row =
      p?.kind === "session" && p.email
        ? (db.prepare("select id from users where email = ?").get(p.email) as
            { id: number } | undefined)
        : undefined;
    if (!row) throw new HttpError(403, "This route needs a session.");
    return row.id;
  };

  r.post(
    "/api/mail/accounts/:accountId/links",
    {
      schema: {
        tags,
        summary:
          "Link a message to a record made from it (404 unless the message is the caller's and the record exists; the same pair twice returns the first link)",
        params: z.object({ accountId: accountIdSchema }),
        body: createBody,
        response: { 201: linkOut, ...errors },
      },
    },
    async (request, reply) => {
      const userId = userIdOf(request);
      // Same 404 for an unknown message, another user's message and an unknown
      // record: the answer reveals nothing the record GET does not already.
      const { accountId } = request.params;
      const { messageId } = request.body;
      if (
        mailScope(db).getMessage(userId, messageId) === null &&
        !(await inMailbox(stalwartActorOf(request), accountId, messageId))
      )
        throw new HttpError(404, "Not found.");
      if (!entityExists(db, request.body.entityType, request.body.entityId))
        throw new HttpError(404, "Not found.");
      const link = createLink(db, userId, actorOf(request), {
        accountId,
        ...request.body,
      });
      return reply.code(201).send(link);
    },
  );

  r.get(
    "/api/mail/accounts/:accountId/messages/:messageId/links",
    {
      schema: {
        tags,
        summary: "The caller's links of one message",
        params: z.object({ accountId: accountIdSchema, messageId: idSchema }),
        response: { 200: z.object({ links: z.array(linkOut) }), ...errors },
      },
    },
    async (request) => ({
      links: listByMessage(
        db,
        userIdOf(request),
        request.params.accountId,
        request.params.messageId,
      ),
    }),
  );

  r.get(
    "/api/mail/accounts/:accountId/links",
    {
      schema: {
        tags,
        summary: "The caller's links to one record",
        params: z.object({ accountId: accountIdSchema }),
        querystring: z.object({
          entityType,
          entityId: z.coerce.number().int().positive(),
        }),
        response: { 200: z.object({ links: z.array(linkOut) }), ...errors },
      },
    },
    async (request) => ({
      links: listByEntity(
        db,
        userIdOf(request),
        request.query.entityType,
        request.query.entityId,
      ),
    }),
  );

  r.delete(
    "/api/mail/accounts/:accountId/links/:id",
    {
      schema: {
        tags,
        summary: "Remove one of the caller's links (404 if it is not theirs)",
        params: z.object({
          accountId: accountIdSchema,
          id: z.coerce.number().int().positive(),
        }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      if (
        !deleteLink(db, userIdOf(request), actorOf(request), request.params.id)
      )
        throw new HttpError(404, "Not found.");
      return reply.code(204).send(null);
    },
  );
}
