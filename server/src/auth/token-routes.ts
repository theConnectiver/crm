import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { aiAccessRoutes } from "../admin/aiAccess.ts";
import { applyPolicy } from "./policy.ts";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { HttpError, errorBodySchema } from "../errors.ts";
import { TOKEN_SCOPES } from "./tokens.ts";

const unauthenticated = z.object({ error: z.string(), message: z.string() });
const errors = {
  400: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  429: errorBodySchema,
};
const info = z.object({
  id: z.number().int(),
  name: z.string(),
  scope: z.enum(TOKEN_SCOPES),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
});
const security = [{ cookieAuth: [] }];
const tags = ["tokens"];

/**
 * Token management. Reserved to the super-admin session (policy "super-admin"): `app.authenticate` reads the
 * cookie only, so an API token, whatever its scope, cannot reach these routes.
 * Register after `setupAuth`.
 */
export async function tokenRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    apiPublicUrl: string | null;
  },
): Promise<void> {
  // AI access (SV-AIAccess): super-admin routes on the same store; they set
  // their own policy, so they are mounted before the "super-admin" default.
  const { db } = deps;
  await app.register(aiAccessRoutes, deps);
  applyPolicy(app, "super-admin-session");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/auth/tokens",
    {
      preHandler: app.authenticate,
      schema: {
        tags,
        security,
        summary: "Create an API token",
        description:
          "The token is in the response only: it is stored hashed and cannot be shown again. A read token may call GET routes only.",
        body: z.object({
          name: z.string().trim().min(1).max(80),
          scope: z.enum(TOKEN_SCOPES),
        }),
        response: {
          201: info.extend({ token: z.string() }),
          401: unauthenticated,
          ...errors,
        },
      },
    },
    async (request, reply) => {
      const { name, scope } = request.body;
      // Record the creating user so the SAFE-2 kill switch reaches this key.
      const email = (request.principal as { email?: string } | undefined)
        ?.email;
      const owner = email
        ? (db.prepare("select id from users where email = ?").get(email) as
            { id: number } | undefined)
        : undefined;
      return reply
        .status(201)
        .send(app.tokens.create(name, scope, null, owner?.id ?? null));
    },
  );

  r.get(
    "/auth/tokens",
    {
      preHandler: app.authenticate,
      schema: {
        tags,
        security,
        summary: "List API tokens, revoked ones included",
        response: { 200: z.array(info), 401: unauthenticated, ...errors },
      },
    },
    async () => app.tokens.list(),
  );

  r.delete(
    "/auth/tokens/:id",
    {
      preHandler: app.authenticate,
      schema: {
        tags,
        security,
        summary: "Revoke an API token",
        description: "Takes effect at once. Revoking twice is not an error.",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        response: { 204: z.null(), 401: unauthenticated, ...errors },
      },
    },
    async (request, reply) => {
      if (!app.tokens.revoke(request.params.id)) {
        throw new HttpError(404, "No such token.");
      }
      return reply.code(204).send(null);
    },
  );
}
