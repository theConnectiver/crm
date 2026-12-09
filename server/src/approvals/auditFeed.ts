import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { ASSISTANT_REDIRECT } from "../assistant/oauth-client.ts";
import { ENTITIES } from "../records/entities.ts";

export const ACTOR_KINDS = ["user", "client", "assistant"] as const;
type ActorKind = (typeof ACTOR_KINDS)[number];

// `session:<email>` is a person, `oauth:<clientId>:<email>` an AI application
// acting for a person, `assistant:...` the built-in assistant, `token:<id>` an
// API key (listed with the clients: it is an outside program).
// The assistant registers itself as an OAuth client with one fixed redirect
// URI (ASSISTANT_REDIRECT); its tool calls are audited as `oauth:<clientId>:...`
// and counted as assistant, other OAuth clients stay "client". Client ids are
// 32 hex characters, so the id sits at a fixed offset after `oauth:`.
const ASSISTANT_REDIRECTS = JSON.stringify([ASSISTANT_REDIRECT]);
const ASSISTANT_CLIENT_SQL = `(actor glob 'oauth:*' and substr(actor, 7, 32) in
  (select client_id from oauth_clients where redirect_uris = '${ASSISTANT_REDIRECTS}'))`;
const KIND_SQL: Record<ActorKind, string> = {
  user: "actor glob 'session:*'",
  client: `((actor glob 'oauth:*' or actor glob 'token:*') and not ${ASSISTANT_CLIENT_SQL})`,
  assistant: `(actor glob 'assistant:*' or ${ASSISTANT_CLIENT_SQL})`,
};

const OAUTH_ACTOR = /^oauth:([^:]+)(?::|$)/;
const PAGE_MAX = 100;

const kindOf = (
  actor: string | null,
  assistantClients: ReadonlySet<string>,
): ActorKind | "system" => {
  if (!actor) return "system";
  const clientId = OAUTH_ACTOR.exec(actor)?.[1];
  if (clientId && assistantClients.has(clientId)) return "assistant";
  if (actor.startsWith("session:")) return "user";
  if (actor.startsWith("assistant:")) return "assistant";
  if (actor.startsWith("oauth:") || actor.startsWith("token:")) return "client";
  return "system";
};

const isUndoable = (entity: string): boolean =>
  Object.hasOwn(ENTITIES, entity) &&
  !(ENTITIES as Record<string, { readOnly?: boolean }>)[entity]!.readOnly;

const itemSchema = z.object({
  id: z.number().int(),
  at: z.string(),
  actor: z.string().nullable(),
  actorKind: z.enum([...ACTOR_KINDS, "system"]),
  actorLabel: z.string().nullable(),
  action: z.enum(["create", "update", "delete"]),
  entity: z.string(),
  recordId: z.number().int(),
  cause: z.string().nullable(),
  undoable: z.boolean(),
});

/**
 * Activity of the whole CRM from the audit log (FND-6): who changed what, with
 * the entry id the undo route takes. Super-admin browser session only, like
 * the other audit reads. Keyset pagination on the entry id.
 */
export async function auditFeedRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  app.withTypeProvider<ZodTypeProvider>().get(
    "/api/audit",
    {
      config: { policy: "super-admin-session" },
      schema: {
        operationId: "audit_list",
        tags: ["approvals"],
        summary: "Audited changes, newest first, filterable by actor kind",
        querystring: z.strictObject({
          actor: z.enum(ACTOR_KINDS).optional(),
          before: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(30),
        }),
        response: {
          200: z.object({
            items: z.array(itemSchema),
            nextBefore: z.number().int().nullable(),
          }),
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    async (request) => {
      const { actor, before, limit } = request.query;
      const rows = db
        .prepare(
          `select id, at, actor, action, entity, record_id as recordId, cause
             from audit_log
            where (? is null or id < ?)
              and (${actor ? KIND_SQL[actor] : "1"})
            order by id desc limit ?`,
        )
        .all(before ?? null, before ?? null, limit + 1) as {
        id: number;
        at: string;
        actor: string | null;
        action: "create" | "update" | "delete";
        entity: string;
        recordId: number;
        cause: string | null;
      }[];
      const page = rows.slice(0, limit);
      const clients = db
        .prepare(
          "select client_id, client_name, redirect_uris from oauth_clients",
        )
        .all() as {
        client_id: string;
        client_name: string;
        redirect_uris: string;
      }[];
      const names = new Map(clients.map((c) => [c.client_id, c.client_name]));
      const assistantClients = new Set(
        clients
          .filter((c) => c.redirect_uris === ASSISTANT_REDIRECTS)
          .map((c) => c.client_id),
      );
      return {
        items: page.map((row) => {
          const clientId = OAUTH_ACTOR.exec(row.actor ?? "")?.[1];
          const actorLabel = clientId
            ? (names.get(clientId) ?? clientId)
            : (row.actor?.split(":").slice(1).join(":") ?? null);
          return {
            ...row,
            actorKind: kindOf(row.actor, assistantClients),
            actorLabel,
            undoable: isUndoable(row.entity),
          };
        }),
        nextBefore: rows.length > limit ? page[page.length - 1]!.id : null,
      };
    },
  );
}
