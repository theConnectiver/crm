import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { actorOf } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import { OAUTH_SCOPES } from "./scopes.ts";

const errors = {
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
};
const grant = z.object({
  id: z.number().int(),
  clientId: z.string(),
  clientName: z.string(),
  userEmail: z.string(),
  scopes: z.array(z.enum(OAUTH_SCOPES)),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});

type Row = {
  id: number;
  client_id: string;
  client_name: string;
  email: string;
  scopes: string;
  created_at: number;
  last_used_at: number | null;
  user_id: number;
};

const iso = (ms: number | null) =>
  ms === null ? null : new Date(ms).toISOString();

/**
 * Connected AI applications (OAuth grants). Browser session only: a user sees
 * and revokes their own grants, the super-admin sees and revokes all of them.
 */
export async function oauthGrantRoutes(
  app: FastifyInstance,
  { db, now }: { db: Db; now: () => number },
): Promise<void> {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["oauth"];

  const viewer = (email: string) => {
    const user = db
      .prepare("select id, role from users where email = ?")
      .get(email) as { id: number; role: string } | undefined;
    if (!user) throw new HttpError(403, "Unknown user.");
    return { id: user.id, superAdmin: user.role === "super-admin" };
  };
  const sessionEmail = (request: { principal?: unknown }) => {
    const p = request.principal as { kind: string; email?: string } | undefined;
    if (p?.kind !== "session" || !p.email)
      throw new HttpError(403, "Session only.");
    return p.email;
  };

  const select = `select g.id, g.client_id, c.client_name, u.email, g.scopes,
      g.created_at, g.user_id,
      (select max(t.last_used_at) from oauth_tokens t where t.grant_id = g.id) as last_used_at
    from oauth_grants g
    join oauth_clients c on c.client_id = g.client_id
    join users u on u.id = g.user_id
    where g.revoked_at is null`;

  r.get(
    "/api/oauth/grants",
    {
      config: { policy: "session" },
      schema: {
        operationId: "oauth_grants_list",
        tags,
        summary:
          "List connected AI applications (yours; the super-admin sees all)",
        response: { 200: z.array(grant), ...errors },
      },
    },
    async (request) => {
      const me = viewer(sessionEmail(request));
      const rows = (
        me.superAdmin
          ? db.prepare(`${select} order by g.id desc`).all()
          : db
              .prepare(`${select} and g.user_id = ? order by g.id desc`)
              .all(me.id)
      ) as Row[];
      return rows.map((row) => ({
        id: row.id,
        clientId: row.client_id,
        clientName: row.client_name,
        userEmail: row.email,
        scopes: row.scopes.split(" ").filter(Boolean) as never,
        createdAt: new Date(row.created_at).toISOString(),
        lastUsedAt: iso(row.last_used_at),
      }));
    },
  );

  r.delete(
    "/api/oauth/grants/:id",
    {
      config: { policy: "session" },
      schema: {
        operationId: "oauth_grants_revoke",
        tags,
        summary: "Revoke a connected application",
        description: "Ends the grant and every token issued under it. Audited.",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const me = viewer(sessionEmail(request));
      const { id } = request.params;
      const row = db
        .prepare(
          "select user_id, client_id, scopes from oauth_grants where id = ? and revoked_at is null",
        )
        .get(id) as
        { user_id: number; client_id: string; scopes: string } | undefined;
      // Not yours reads as not found, so ids cannot be probed.
      if (!row || (!me.superAdmin && row.user_id !== me.id)) {
        throw new HttpError(404, "Grant not found.");
      }
      db.transaction(() => {
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "oauth_grants",
          recordId: id,
          before: { revoked: false, clientId: row.client_id },
          after: { revoked: true },
          cause: "revoked",
        });
        db.prepare("update oauth_grants set revoked_at = ? where id = ?").run(
          now(),
          id,
        );
      })();
      return reply.code(204).send(null);
    },
  );
}
