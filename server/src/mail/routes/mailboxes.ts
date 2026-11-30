import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { errorBodySchema, HttpError } from "../../errors.ts";
import {
  stalwartAs,
  toAdminErrorEnvelope,
} from "../../stalwart/admin/index.ts";
import { listMailAccounts, resolveMailAccount, type Actor } from "../access.ts";
import { listMailboxes } from "../jmap/mailbox.ts";

const errors = {
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};

const accountSchema = z.object({
  accountId: z.string(),
  email: z.string(),
});

const mailboxSchema = z.object({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  role: z.string().nullable(),
  sortOrder: z.number(),
  totalEmails: z.number(),
  unreadEmails: z.number(),
  isSubscribed: z.boolean(),
});

/** The guard gave this session an Actor; a route reaching here without one is a bug. */
export function actorOf(request: FastifyRequest): Actor {
  if (!request.actor) throw new HttpError(403, "This route needs a session.");
  return request.actor;
}

/** Run a Stalwart call and turn its failure into a safe HTTP error. */
export async function viaStalwart<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const { error: e } = toAdminErrorEnvelope(error);
    throw new HttpError(e.httpStatus, e.message);
  }
}

/** Mailbox switcher data and the folder list of one account. Session only: a token has no user. */
export async function mailboxRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  r.get(
    "/api/mail/accounts",
    {
      schema: {
        tags,
        summary:
          "Mailboxes the caller may open: themselves, or every CRM user for the super-admin",
        response: { 200: z.array(accountSchema), ...errors },
      },
    },
    async (request) => listMailAccounts(db, actorOf(request)),
  );

  r.get(
    "/api/mail/mailboxes",
    {
      schema: {
        tags,
        summary: "Folders of a mailbox account, with counters",
        querystring: z.object({
          account: z
            .string()
            .min(1)
            .optional()
            .describe("Stalwart account id; own account when absent"),
        }),
        response: { 200: z.array(mailboxSchema), ...errors },
      },
    },
    async (request) => {
      const actor = actorOf(request);
      const accountId = resolveMailAccount(db, actor, request.query.account);
      return viaStalwart(() => listMailboxes(stalwartAs(actor), accountId));
    },
  );
}
