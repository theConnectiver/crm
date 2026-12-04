// Mail links API (INT-9, PRD 15 I5). Policy `own-account`: a session, and the
// account in the URL must be the user's own. Rows are also scoped to the user,
// so another user's link answers 404, the same as a missing one.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { errorBodySchema, HttpError } from "../../errors.ts";
import { actorOf } from "../../auth/guard.ts";
import { accountIdSchema } from "../routes/mailboxes.ts";
import {
  createLink,
  deleteLink,
  ENTITY_TYPES,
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
          "Link a message to a record made from it (the same pair twice returns the first link)",
        params: z.object({ accountId: accountIdSchema }),
        body: createBody,
        response: { 201: linkOut, ...errors },
      },
    },
    async (request, reply) => {
      const link = createLink(db, userIdOf(request), actorOf(request), {
        accountId: request.params.accountId,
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
