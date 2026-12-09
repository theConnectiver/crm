import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { TOKEN_SCOPES } from "../auth/tokens.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { ENTITY_NAMES } from "../records/entities.ts";
import { notFound } from "./shared.ts";

/**
 * Domains a key can be limited to. Search, activity and attachments read across
 * entities and do not filter by domain, so only an unrestricted key reaches them.
 */
export const AI_ACCESS_DOMAINS = [...ENTITY_NAMES, "meta", "sync"] as const;

const KEY_ENTITY = "api_tokens";
const LOG_LIMIT_MAX = 200;

const unauthenticated = z.object({ error: z.string(), message: z.string() });
const errors = {
  400: errorBodySchema,
  401: unauthenticated,
  403: errorBodySchema,
  404: errorBodySchema,
  429: errorBodySchema,
};
const key = z.object({
  id: z.number().int(),
  name: z.string(),
  scope: z.enum(TOKEN_SCOPES),
  domains: z.array(z.string()).nullable(),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
});
const tags = ["ai-access"];
const config = { policy: "super-admin" } as const;

// The key an audit row is about: the key itself for its lifecycle rows, the
// acting key (`token:<id>`) for a write made with one.
const KEY_OF_ROW = `case when entity = '${KEY_ENTITY}' then record_id
  when actor glob 'token:[0-9]*' then cast(substr(actor, 7) as integer)
  else null end`;
const OAUTH_ACTOR = /^oauth:([^:]+):/;

/**
 * AI access (SV-AIAccess): API keys on the token store, with rights per
 * domain. Super-admin session only (a token never reaches these routes).
 * The secret is in the creation response only: the store keeps its digest.
 */
export async function aiAccessRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    apiPublicUrl: string | null;
  },
): Promise<void> {
  const { db, actorOf, apiPublicUrl } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();
  const base = "/api/admin/ai-access";

  r.get(
    base,
    {
      config,
      schema: {
        tags,
        summary: "API address and the domains a key can be limited to",
        response: {
          200: z.object({
            apiUrl: z.string().nullable(),
            mcpUrl: z.string().nullable(),
            oauthMetadataUrl: z.string().nullable(),
            domains: z.array(z.string()),
          }),
          ...errors,
        },
      },
    },
    async () => ({
      apiUrl: apiPublicUrl,
      mcpUrl: apiPublicUrl ? `${apiPublicUrl}/mcp` : null,
      oauthMetadataUrl: apiPublicUrl
        ? `${apiPublicUrl}/.well-known/oauth-authorization-server`
        : null,
      domains: [...AI_ACCESS_DOMAINS],
    }),
  );

  r.get(
    `${base}/keys`,
    {
      config,
      schema: {
        tags,
        summary: "List API keys, revoked ones included",
        response: { 200: z.array(key), ...errors },
      },
    },
    async () => app.tokens.list(),
  );

  r.post(
    `${base}/keys`,
    {
      // Minting a secret: the super-admin's browser session only, never an OAuth token.
      config: { policy: "super-admin-session" },
      schema: {
        tags,
        summary: "Create an API key",
        description:
          "The secret is in this response only: it is stored hashed and cannot be shown again. Without `domains` the key reaches every domain.",
        body: z.strictObject({
          name: z.string().trim().min(1).max(80),
          scope: z.enum(TOKEN_SCOPES),
          domains: z.array(z.enum(AI_ACCESS_DOMAINS)).min(1).optional(),
        }),
        response: { 201: key.extend({ token: z.string() }), ...errors },
      },
    },
    async (request, reply) => {
      const { name, scope, domains } = request.body;
      const unique = domains ? [...new Set(domains)] : null;
      const created = db.transaction(() => {
        const owner = db
          .prepare("select id from users where email = ?")
          .get(
            (request.principal as { email?: string } | undefined)?.email ?? "",
          ) as { id: number } | undefined;
        const made = app.tokens.create(name, scope, unique, owner?.id ?? null);
        const { token: _secret, ...info } = made;
        writeAudit(db, {
          actor: actorOf(request),
          action: "create",
          entity: KEY_ENTITY,
          recordId: made.id,
          after: info,
        });
        return made;
      })();
      return reply.status(201).send(created);
    },
  );

  r.delete(
    `${base}/keys/:id`,
    {
      config,
      schema: {
        tags,
        summary: "Revoke an API key",
        description: "Takes effect at once. Revoking twice is not an error.",
        params: z.object({ id: z.coerce.number().int().min(1) }),
        response: { 204: z.null(), ...errors },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const existing = app.tokens.list().find((k) => k.id === id);
      if (!existing) throw notFound("Key");
      // The audit entry goes first, in the same transaction as the revocation.
      db.transaction(() => {
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: KEY_ENTITY,
          recordId: id,
          before: existing,
        });
        app.tokens.revoke(id);
      })();
      return reply.code(204).send(null);
    },
  );

  r.get(
    `${base}/log`,
    {
      config,
      schema: {
        tags,
        summary: "Actions of the API keys, newest first",
        description:
          "Writes made with a key, and the creation and revocation of keys. Reads are not recorded.",
        querystring: z.strictObject({
          key: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(LOG_LIMIT_MAX).default(50),
        }),
        response: {
          200: z.array(
            z.object({
              id: z.number().int(),
              at: z.string(),
              actor: z.string().nullable(),
              keyId: z.number().int().nullable(),
              client: z.string().nullable(),
              action: z.string(),
              entity: z.string(),
              recordId: z.number().int(),
            }),
          ),
          ...errors,
        },
      },
    },
    async (request) => {
      const { key: keyId, limit } = request.query;
      const rows = db
        .prepare(
          `select id, at, actor, action, entity, record_id as recordId,
                  ${KEY_OF_ROW} as keyId
             from audit_log
            where (actor glob 'token:[0-9]*' or actor glob 'oauth:*'
                   or entity in (?, 'oauth_grants'))
              and (? is null or (${KEY_OF_ROW}) = ?)
            order by id desc limit ?`,
        )
        .all(KEY_ENTITY, keyId ?? null, keyId ?? null, limit) as {
        actor: string | null;
      }[];
      const names = new Map(
        (
          db
            .prepare("select client_id, client_name from oauth_clients")
            .all() as { client_id: string; client_name: string }[]
        ).map((c) => [c.client_id, c.client_name]),
      );
      return rows.map((row) => {
        const id = OAUTH_ACTOR.exec(row.actor ?? "")?.[1];
        return { ...row, client: id ? (names.get(id) ?? id) : null };
      }) as never;
    },
  );
}
