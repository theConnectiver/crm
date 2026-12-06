// `POST|DELETE /api/mail/accounts/:accountId/messages/:messageId/appointments/outcome`
// (INT-7): record that the user added or dismissed the suggested appointment of
// a message, or clear that record (undo). Policy `own-account`: a session, and
// the account in the URL must be the caller's own. The row is always the
// caller's own (see suggestionOutcome.ts); no message body is read or stored.

import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { accountIdSchema, errors } from "../mail/routes/mailboxes.ts";
import {
  clearOutcome,
  requireUserId,
  SUGGESTION_OUTCOMES,
  writeOutcome,
} from "./suggestionOutcome.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");

export async function intakeOutcomeRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const path =
    "/api/mail/accounts/:accountId/messages/:messageId/appointments/outcome";
  const params = z.object({ accountId: accountIdSchema, messageId: idSchema });

  r.post(
    path,
    {
      schema: {
        tags: ["intake"],
        summary:
          "Record that the suggested appointment of a message was added or dismissed",
        params,
        body: z
          .object({
            action: z.enum(SUGGESTION_OUTCOMES),
            eventId: z.string().min(1).max(200).optional(),
          })
          .strict(),
        response: {
          200: z.object({ outcome: z.enum(SUGGESTION_OUTCOMES) }),
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const userId = requireUserId(db, request);
      const { action, eventId } = request.body;
      writeOutcome(
        db,
        userId,
        request.params.messageId,
        action,
        eventId ?? null,
      );
      return reply
        .header("cache-control", "private, no-store")
        .send({ outcome: action });
    },
  );

  r.delete(
    path,
    {
      schema: {
        tags: ["intake"],
        summary: "Forget the outcome of the suggested appointment of a message",
        params,
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      clearOutcome(db, requireUserId(db, request), request.params.messageId);
      return reply.status(204).send(null);
    },
  );
}
