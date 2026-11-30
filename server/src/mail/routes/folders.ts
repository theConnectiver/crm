import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import { HttpError } from "../../errors.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import {
  createMailbox,
  destroyMailbox,
  updateMailbox,
} from "../jmap/folders.ts";
import { accountIdSchema, actorOf, errors, viaStalwart } from "./mailboxes.ts";

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
const nameSchema = z.string().trim().min(1).max(255);

/**
 * Folder management of one account: create, rename, subscribe, delete. Every
 * route is `own-account`; the account is the one in the URL. Stalwart refuses
 * to delete a folder that still holds messages, and its message is passed on.
 */
export async function folderRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  r.post(
    "/api/mail/accounts/:accountId/mailboxes",
    {
      schema: {
        tags,
        summary: "Create a folder",
        params: z.object({ accountId: accountIdSchema }),
        body: z.object({
          name: nameSchema,
          parentId: idSchema.nullable().optional(),
        }),
        response: { 201: z.object({ id: z.string() }), ...errors },
      },
    },
    async (request, reply) => {
      const id = await viaStalwart(() =>
        createMailbox(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.body,
        ),
      );
      return reply.code(201).send({ id });
    },
  );

  r.patch(
    "/api/mail/accounts/:accountId/mailboxes/:mailboxId",
    {
      schema: {
        tags,
        summary: "Rename a folder or change its subscription",
        params: z.object({ accountId: accountIdSchema, mailboxId: idSchema }),
        body: z.object({
          name: nameSchema.optional(),
          isSubscribed: z.boolean().optional(),
        }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { name, isSubscribed } = request.body;
      if (name === undefined && isSubscribed === undefined) {
        throw new HttpError(400, "Nothing to change.");
      }
      await viaStalwart(() =>
        updateMailbox(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.params.mailboxId,
          { name, isSubscribed },
        ),
      );
      return reply.code(204).send(null);
    },
  );

  r.delete(
    "/api/mail/accounts/:accountId/mailboxes/:mailboxId",
    {
      schema: {
        tags,
        summary:
          "Delete a folder; a folder that holds messages is refused (409)",
        params: z.object({ accountId: accountIdSchema, mailboxId: idSchema }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      await viaStalwart(() =>
        destroyMailbox(
          stalwartAs(actorOf(request)),
          request.params.accountId,
          request.params.mailboxId,
        ),
      );
      return reply.code(204).send(null);
    },
  );
}
