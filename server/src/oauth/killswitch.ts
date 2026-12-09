import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { actorOf } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";

/**
 * Kill switch (SAFE-2): one action ends every OAuth grant, OAuth token and
 * crm_ key of one user, with one audit row. Browser session only. A user may
 * trigger it for themself, the super-admin for anyone.
 * Ownerless keys (made before keys recorded their creator and not attributable
 * from the audit log) cannot be tied to a user: only a super-admin's switch
 * revokes them, so an ordinary user's switch never touches them. Anyone else gets 404, so
 * ids cannot be probed. Afterwards a fresh authorization works as usual.
 */
export async function killSwitchRoutes(
  app: FastifyInstance,
  { db, now }: { db: Db; now: () => number },
): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/api/users/:id/revoke-access",
    {
      config: { policy: "session" },
      schema: {
        operationId: "users_revoke_access",
        tags: ["oauth"],
        summary: "Revoke every connected application and API key of a user",
        description:
          "Kill switch. Ends all OAuth grants and tokens and all crm_ keys of the user at once. One audit row. Yourself (`me`), or any user for the super-admin.",
        body: z.strictObject({}).nullish(),
        params: z.object({
          id: z.union([z.literal("me"), z.coerce.number().int().min(1)]),
        }),
        response: {
          200: z.object({
            grants: z.number().int(),
            keys: z.number().int(),
          }),
          401: errorBodySchema,
          403: errorBodySchema,
          404: errorBodySchema,
        },
      },
    },
    async (request) => {
      const email = (request.principal as { email?: string } | undefined)
        ?.email;
      const me = email
        ? (db
            .prepare("select id, role from users where email = ?")
            .get(email) as { id: number; role: string } | undefined)
        : undefined;
      if (!me) throw new HttpError(403, "Unknown user.");
      const id = request.params.id === "me" ? me.id : request.params.id;
      if (me.id !== id && me.role !== "super-admin")
        throw new HttpError(404, "User not found.");
      if (!db.prepare("select 1 from users where id = ?").get(id))
        throw new HttpError(404, "User not found.");
      const t = now();
      return db.transaction(() => {
        const grants = db
          .prepare(
            "update oauth_grants set revoked_at = ? where user_id = ? and revoked_at is null",
          )
          .run(t, id).changes;
        // Pending authorization codes of the user cannot be exchanged any more.
        db.prepare(
          `update oauth_codes set used_at = ?
            where used_at is null
              and grant_id in (select id from oauth_grants where user_id = ?)`,
        ).run(t, id);
        const keys = db
          .prepare(
            `update api_tokens set revoked_at = ?
              where revoked_at is null and (user_id = ? or (? = 1 and user_id is null))`,
          )
          .run(t, id, me.role === "super-admin" ? 1 : 0).changes;
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "users",
          recordId: id,
          cause: "kill_switch",
          after: { grantsRevoked: grants, keysRevoked: keys },
        });
        return { grants, keys };
      })();
    },
  );
}
