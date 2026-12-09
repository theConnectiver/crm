import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";
import { PERIODS, salesForecast } from "./forecast.ts";

const totals = {
  count: z.number().int(),
  amount: z.number(),
  weighted: z.number(),
};
const forecast = z.object({
  group: z.enum(PERIODS),
  byStage: z.array(
    z.object({ stage: z.string(), probability: z.number(), ...totals }),
  ),
  byPeriod: z.array(z.object({ period: z.string(), ...totals })),
  cells: z.array(
    z.object({ period: z.string(), stage: z.string(), ...totals }),
  ),
  total: z.object(totals),
});

/** Read-only reports. Register inside the same scope as the records routes. */
export async function reportsRoutes(
  app: FastifyInstance,
  { db }: { db: Db },
): Promise<void> {
  applyPolicy(app, "session-or-token");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/reports/forecast",
    {
      schema: {
        tags: ["reports"],
        summary: "Sales forecast by stage and period",
        description:
          "Open (not archived) deals: amount times stage probability, grouped by stage and by the month or quarter of the expected closing date (period `none` when a deal has no date).",
        querystring: z.object({ group: z.enum(PERIODS).default("month") }),
        response: {
          200: forecast,
          400: errorBodySchema,
          401: errorBodySchema,
          403: errorBodySchema,
        },
      },
    },
    async (request) => salesForecast(db, request.query.group),
  );
}
