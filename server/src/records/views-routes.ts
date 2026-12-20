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
// OAuth token sees the kinds its read scopes cover, and every caller keeps
// each resource's own access rule (see the handler below).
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
        description: `Every word of q must appear in a record, in any order. Each resource returns at most max_results rows (default ${DEFAULT_MAX_RESULTS}, cap ${MAX_RESULTS_CAP}). Companies, contacts and deals rank a name match first; ties and the other resources go newest first. A blank q returns an empty list.`,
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
      const access = request.access;
      const session = request.principal?.kind === "session";
      // Each resource keeps the access rule of its own routes, on top of the
      // route requirement and the OAuth scopes: quotes and sequences refuse
      // API tokens (policy session-or-oauth), tags need the tags read grant,
      // and a sequence is the owner's own data (the super-admin sees all).
      const allowed = SEARCH_RESOURCES.filter((r) => {
        if (scopes && !satisfies(scopes, SEARCH_SCOPE[r])) return false;
        if ((r === "quotes" || r === "sequences") && !session) return false;
        if (r === "sequences" && !access) return false;
        if (r === "tags" && access && !access.grant("tags", "read"))
          return false;
        return true;
      });
      const wanted = (resources ?? SEARCH_RESOURCES).filter((r) =>
        allowed.includes(r),
      );
      const viewer =
        session && access
          ? { userId: access.userId, superAdmin: access.superAdmin }
          : undefined;
      return globalSearch(db, q, wanted, max_results, viewer);
    },
  );
}
