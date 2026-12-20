import type { FastifyInstance, FastifyRequest } from "fastify";
import { applyPolicy } from "../auth/policy.ts";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { satisfies, type OAuthScope } from "../oauth/scopes.ts";
import { listActivity } from "./activity.ts";
import {
  DEFAULT_MAX_RESULTS,
  MAX_RESULTS_CAP,
  SEARCH_RESOURCES,
  globalSearch,
  type SearchResource,
} from "./search.ts";

// The route needs only contacts:read, but it returns every kind of record: an
// OAuth token sees the kinds its read scopes cover (a session sees all). The
// scope of each new resource is the area its own routes live in (quotes read
// like deals, sequences like tasks, tags like tags).
const SEARCH_SCOPE: Record<SearchResource, OAuthScope> = {
  companies: "companies:read",
  contacts: "contacts:read",
  deals: "deals:read",
  tasks: "tasks:read",
  contact_notes: "notes:read",
  deal_notes: "deals:read",
  custom_records: "contacts:read",
  quotes: "deals:read",
  sequences: "tasks:read",
  tags: "tags:read",
};
const ACTIVITY_SCOPE: Record<string, OAuthScope> = {
  "company.created": "companies:read",
  "contact.created": "contacts:read",
  "contactNote.created": "notes:read",
  "deal.created": "deals:read",
  "dealNote.created": "deals:read",
};
const EMBED_SCOPE = {
  company: "companies:read",
  contact: "contacts:read",
  deal: "deals:read",
  contact_note: "notes:read",
  deal_note: "deals:read",
} as const;

/** The granted scopes of an OAuth caller, or undefined for any other caller. */
const oauthScopes = (
  request: FastifyRequest,
): readonly string[] | undefined => {
  const p = request.principal;
  return p?.kind === "session" ? p.oauth?.scopes : undefined;
};

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
};
const object = z.record(z.string(), z.unknown()).nullable();

const activityItem = z.object({
  id: z.string(),
  type: z.string(),
  date: z.string().nullable(),
  company_id: z.number().int().nullable(),
  sales_id: z.number().int().nullable(),
  company: object,
  contact: object,
  deal: object,
  contact_note: object,
  deal_note: object,
});

const searchResult = z.object({
  resource: z.enum(SEARCH_RESOURCES),
  record_id: z.number().int(),
  title: z.string().nullable(),
  subtitle: z.string().nullable(),
  contact_id: z.number().int().nullable(),
  deal_id: z.number().int().nullable(),
  date: z.string().nullable(),
  content: z.string(),
  object_key: z.string().nullable(),
});

/** Read-only routes over the activity log and global search. Register inside the same scope as the records routes. */
export async function viewsRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/activity",
    {
      schema: {
        tags: ["views"],
        summary: "Activity log, newest first",
        querystring: z.object({
          company_id: z.coerce.number().int().min(1).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
          offset: z.coerce.number().int().min(0).default(0),
        }),
        response: { 200: z.array(activityItem), ...errors },
      },
    },
    async (request) => {
      const scopes = oauthScopes(request);
      if (!scopes) return listActivity(db, request.query);
      const types = Object.entries(ACTIVITY_SCOPE)
        .filter(([, scope]) => satisfies(scopes, scope))
        .map(([type]) => type);
      return listActivity(db, { ...request.query, types }).map((row) => {
        const out: Record<string, unknown> = { ...row };
        for (const [column, scope] of Object.entries(EMBED_SCOPE)) {
          if (!satisfies(scopes, scope)) out[column] = null;
        }
        return out as typeof row;
      });
    },
  );

  r.get(
    "/api/search",
    {
      schema: {
        tags: ["views"],
        summary: "Global search across resources",
        description: `Every word of q must appear in a record, in any order. Each resource returns at most max_results rows (default ${DEFAULT_MAX_RESULTS}, cap ${MAX_RESULTS_CAP}). Companies, contacts, deals, quotes, sequences and tags rank a name match first; ties and the other resources go newest first. Quotes match their line labels, sequences their step texts. Sequences are the caller's own rows (all for the super-admin); an API token gets no quote or sequence. A blank q returns an empty list.`,
        querystring: z.object({
          q: z.string().max(200),
          resources: z
            .string()
            .optional()
            .transform((value) => (value ? value.split(",") : undefined))
            .pipe(z.array(z.enum(SEARCH_RESOURCES)).optional())
            .describe(
              "Comma separated subset of " + SEARCH_RESOURCES.join(", "),
            ),
          max_results: z.coerce
            .number()
            .int()
            .min(1)
            .default(DEFAULT_MAX_RESULTS),
        }),
        response: { 200: z.array(searchResult), ...errors },
      },
    },
    async (request) => {
      const { q, resources, max_results } = request.query;
      const scopes = oauthScopes(request);
      const allowed = scopes
        ? SEARCH_RESOURCES.filter((r) => satisfies(scopes, SEARCH_SCOPE[r]))
        : SEARCH_RESOURCES;
      let wanted = (resources ?? SEARCH_RESOURCES).filter((r) =>
        allowed.includes(r),
      );
      // The guard's role gate covers contacts, companies and deals (quotes read
      // like deals, so the gate covers them too). Beyond it: tags need the
      // role's read on the tags entity, like GET /api/tags. An API token is not
      // role-checked and reads them like that route does.
      const access = request.access;
      if (
        access &&
        !access.superAdmin &&
        access.grant("tags", "read") === undefined
      ) {
        wanted = wanted.filter((r) => r !== "tags");
      }
      // Quotes and sequences sit behind "session-or-oauth" routes, which refuse
      // an API token: it has no user. Sequences are the caller's own rows (all
      // for the super-admin), exactly like GET /api/sequences.
      const session =
        request.principal?.kind === "session" ? request.principal : undefined;
      if (!session) {
        wanted = wanted.filter((r) => r !== "quotes" && r !== "sequences");
      }
      let sequenceOwners: number[] | null | undefined;
      if (session && wanted.includes("sequences")) {
        const me = db
          .prepare("select id, role from users where email = ?")
          .get(session.email) as { id: number; role: string } | undefined;
        if (me) sequenceOwners = me.role === "super-admin" ? null : [me.id];
        else wanted = wanted.filter((r) => r !== "sequences");
      }
      return globalSearch(db, q, wanted, max_results, { sequenceOwners });
    },
  );
}
