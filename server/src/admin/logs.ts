import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import { adminErrors } from "./domains.ts";
import { adminClient, viaStalwart } from "./shared.ts";

// Server logs (SV-System), read only. Stalwart's `x:Log/query` filter syntax is
// not in the published schema, so the filter runs here, over the most recent
// window the server hands back; `partial` says when the window was not enough.

/** Most log entries read from Stalwart for one request. */
export const LOG_SCAN_LIMIT = 2000;
const DETAILS_MAX = 2000;

const LEVELS = ["error", "warn", "info", "debug", "trace"] as const;

const query = z.object({
  level: z.enum(LEVELS).optional(),
  /** Event name, or the start of one: `smtp.` matches every SMTP event. */
  event: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]{1,64}$/)
    .optional(),
  /** Text the details must contain, case-insensitive. */
  q: z.string().trim().min(1).max(200).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
});

const lineSchema = z.object({
  timestamp: z.string(),
  level: z.string(),
  event: z.string(),
  details: z.string(),
});
const responseSchema = z.object({
  lines: z.array(lineSchema),
  /** Entries read from the server before filtering. */
  scanned: z.number(),
  /** Entries the server holds. */
  total: z.number(),
  /** True when the server holds more entries than were scanned. */
  partial: z.boolean(),
});

// A credential that slipped into an event text is masked before it leaves.
const CREDENTIAL = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
export const redactDetails = (text: string): string =>
  text.replace(CREDENTIAL, "$1 [redacted]").slice(0, DETAILS_MAX);

export async function logRoutes(app: FastifyInstance): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/admin/logs",
    {
      schema: {
        tags: ["admin"],
        summary: "Server log lines matching a filter, newest first",
        querystring: query,
        response: { 200: responseSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { level, event, q, from, to, limit } = request.query;
      const admin = adminClient(request);
      const { ids, total } = await viaStalwart(() =>
        admin.query("x:Log", { limit: LOG_SCAN_LIMIT }),
      );
      const { list } = await viaStalwart(() => admin.get("x:Log", ids));
      const needle = q?.toLowerCase();
      const fromMs = from === undefined ? undefined : Date.parse(from);
      const toMs = to === undefined ? undefined : Date.parse(to);
      const lines = list
        .filter((l) => {
          const at = Date.parse(l.timestamp);
          return (
            (level === undefined || l.level === level) &&
            (event === undefined || l.event.startsWith(event)) &&
            (needle === undefined ||
              l.details.toLowerCase().includes(needle)) &&
            (fromMs === undefined || at >= fromMs) &&
            (toMs === undefined || at <= toMs)
          );
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, limit)
        .map(({ timestamp, level: lv, event: ev, details }) => ({
          timestamp,
          level: lv,
          event: ev,
          details: redactDetails(details),
        }));
      const held = total ?? ids.length;
      return {
        lines,
        scanned: list.length,
        total: held,
        partial: held > list.length,
      };
    },
  );
}
