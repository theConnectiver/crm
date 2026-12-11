import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { errorBodySchema, HttpError } from "../errors.ts";
import { stalwartAs } from "../stalwart/admin/index.ts";
import { isIanaZone } from "./ics.ts";
import { DEFAULT_ZONE, readBusy } from "./freebusy.ts";
import { fail } from "./routes.ts";

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  422: errorBodySchema,
  429: errorBodySchema,
  500: errorBodySchema,
  502: errorBodySchema,
  503: errorBodySchema,
  504: errorBodySchema,
};
const MAX_WINDOW_MS = 93 * 86_400_000;
const utc = z.string().datetime();

/** Busy slots of an account's own calendars. */
export async function freeBusyRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "own-account");
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.get(
    "/api/calendar/accounts/:accountId/free-busy",
    {
      schema: {
        tags: ["calendar"],
        summary:
          "Busy slots of the account's own calendars over a window (merged, UTC; shared calendars are ignored)",
        params: z.object({
          accountId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        }),
        querystring: z.object({
          from: utc.describe("Window start, UTC date-time"),
          to: utc.describe("Window end, UTC date-time (at most 93 days)"),
          timeZone: z
            .string()
            .max(64)
            .refine(isIanaZone, "Unknown time zone")
            .optional()
            .describe(
              `Zone for all-day and floating events (default ${DEFAULT_ZONE})`,
            ),
        }),
        response: {
          200: z.object({
            from: z.string(),
            to: z.string(),
            timeZone: z.string(),
            busy: z.array(z.object({ start: z.string(), end: z.string() })),
          }),
          ...errors,
        },
      },
    },
    async (request) => {
      const { from, to, timeZone = DEFAULT_ZONE } = request.query;
      const span = Date.parse(to) - Date.parse(from);
      if (span <= 0) throw new HttpError(400, "`to` must be after `from`.");
      if (span > MAX_WINDOW_MS) {
        throw new HttpError(400, "The window is at most 93 days.");
      }
      try {
        const busy = await readBusy(
          stalwartAs(request.actor!),
          request.params.accountId,
          { from, to },
          timeZone,
        );
        return { from, to, timeZone, busy };
      } catch (error) {
        return fail(request, error);
      }
    },
  );
}
