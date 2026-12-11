import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../../auth/policy.ts";
import type { Db } from "../../db/open.ts";
import { errorBodySchema, HttpError, isAccountNotFound } from "../../errors.ts";
import { viaStalwart } from "../../admin/shared.ts";
import { stalwartAs } from "../../stalwart/admin/index.ts";
import { listMailAccounts, type Actor } from "../access.ts";
import { ensureArchive } from "../jmap/archive.ts";
import { listMailboxes } from "../jmap/mailbox.ts";

export const errors = {
  401: errorBodySchema,
  403: errorBodySchema,
  400: errorBodySchema,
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

export const accountIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id")
  .describe("Stalwart account id");

export const mailboxSchema = z.object({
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

/** Run a Stalwart call and turn its failure into a safe HTTP error (an unknown account is a 404). */
export { viaStalwart } from "../../admin/shared.ts";

/**
 * Mailbox switcher data and the folder list of one account. Session only: a
 * token has no user. The folder list is `own-account`: the guard keeps a user
 * on their own account (the super-admin may open any), the handler only uses
 * the account named in the URL.
 */
export async function mailboxRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["mail"];

  r.get(
    "/api/mail/accounts",
    {
      // No :accountId in the URL: the answer is limited to the accounts the user may open.
      config: { policy: "session-or-oauth" },
      schema: {
        tags,
        summary:
          "Mailboxes the caller may open: themselves, or every Stalwart account for the super-admin",
        response: { 200: z.array(accountSchema), ...errors },
      },
    },
    async (request) =>
      viaStalwart(() =>
        listMailAccounts(db, actorOf(request), () =>
          stalwartAs(actorOf(request)),
        ),
      ),
  );

  r.get(
    "/api/mail/accounts/:accountId/mailboxes",
    {
      schema: {
        tags,
        summary: "Folders of a mailbox account, with counters",
        params: z.object({ accountId: accountIdSchema }),
        response: { 200: z.array(mailboxSchema), ...errors },
      },
    },
    async (request) =>
      viaStalwart(async () => {
        const actor = actorOf(request);
        const admin = stalwartAs(actor);
        const { accountId } = request.params;
        let boxes;
        try {
          boxes = await listMailboxes(admin, accountId);
        } catch (error) {
          if (!isAccountNotFound(error)) throw error;
          // JMAP has no mail account behind an account that exists but holds no
          // mailbox yet: that is an empty folder list, not a missing account.
          const known = await listMailAccounts(db, actor, () => admin).catch(
            () => [],
          );
          if (known.some((a) => a.accountId === accountId)) return [];
          throw error;
        }
        // Archives are listed for every account, even before the first archive.
        // Archive is optional here: whatever stops its provisioning leaves the
        // plain list, so an Archive-only problem never hides the whole mailbox.
        // A real failure (not a conflict or a read-only mailbox) is logged.
        return ensureArchive(admin, accountId, boxes).catch(
          (error: unknown) => {
            const status = error instanceof HttpError ? error.statusCode : null;
            if (status !== 409 && status !== 403)
              request.log.error(
                {
                  accountId,
                  errorClass:
                    error instanceof Error
                      ? error.constructor.name
                      : typeof error,
                  status,
                },
                "Archive provisioning failed; returning the plain folder list",
              );
            return boxes;
          },
        );
      }),
  );
}
