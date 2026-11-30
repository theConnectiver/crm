import type { FastifyInstance } from "fastify";
import { applyPolicy } from "../auth/policy.ts";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { listActivity } from "./activity.ts";
import {
  DEFAULT_MAX_RESULTS,
  MAX_RESULTS_CAP,
  SEARCH_RESOURCES,
  globalSearch,
} from "./search.ts";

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
    async (request) => listActivity(db, request.query),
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
      return globalSearch(db, q, resources, max_results);
    },
  );
}
