import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { contactDeps } from "../records/routes.ts";
import type { BookInit } from "./ensureBook.ts";
import { mergeBody, mergeContacts } from "./merge.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  503: errorBodySchema,
};

/** Merge two contacts. Register it inside an authenticated scope, after the records routes. */
export async function contactMergeRoutes(
  app: FastifyInstance,
  {
    db,
    actorOf = () => null,
    initBook,
  }: {
    db: Db;
    actorOf?: (request: FastifyRequest) => string | null;
    initBook?: BookInit;
  },
): Promise<void> {
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/contacts/merge",
    {
      schema: {
        tags: ["records"],
        summary: "Merge a contact into another one",
        description:
          "The winner keeps its values and takes what it lacks (e-mails, phones, empty fields, tags). The loser's notes, tasks, deals and appointments move to the winner, then the loser is deleted, on Stalwart too. Audited; all CRM changes are one transaction. Needs a session (a token has no actor on Stalwart: 403). Answers the winner.",
        body: mergeBody,
        response: { 200: z.record(z.string(), z.unknown()), ...errors },
      },
    },
    async (request) =>
      mergeContacts(
        contactDeps(db, request, actorOf(request), initBook),
        request.body,
      ),
  );
}
