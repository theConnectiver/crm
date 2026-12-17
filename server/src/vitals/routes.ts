import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { errorBodySchema } from "../errors.ts";

export const VITALS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const VITALS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const METRICS = ["INP", "LCP", "CLS"] as const;
type MetricName = (typeof METRICS)[number];

/** The nearest-rank 75th percentile; 0 for no sample. */
export function p75(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(0.75 * sorted.length) - 1]!;
}

/** Delete samples older than the retention window; returns how many rows went. */
export function purgeExpiredVitals(db: Db, nowMs: number): number {
  const cutoff = new Date(nowMs - VITALS_RETENTION_MS).toISOString();
  return db.prepare("delete from web_vitals where created_at < ?").run(cutoff)
    .changes;
}

const screenSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => value.startsWith("/") && !value.startsWith("//"), {
    message: "screen must be a route pattern",
  })
  .refine((value) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(value), {
    message: "screen must not be a full URL",
  })
  .refine((value) => !/[?#\s]/.test(value), {
    message: "screen must not carry a query, a fragment or spaces",
  });

const metricSchema = z
  .object({
    name: z.enum(METRICS),
    value: z.number().finite().min(0).max(3_600_000),
  })
  .strict();

const batchSchema = z
  .object({
    screen: screenSchema,
    metrics: z.array(metricSchema).min(1).max(20),
  })
  .strict();

const summarySchema = z.object({
  screen: z.string(),
  inp: z.number().nullable(),
  lcp: z.number().nullable(),
  cls: z.number().nullable(),
  samples: z.number().int(),
});

const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  413: errorBodySchema,
};

const isMetric = (value: string): value is MetricName =>
  (METRICS as readonly string[]).includes(value);

/**
 * Web Vitals (SPEED-1). Any signed-in user reports the measurements of one
 * page view; only the super-admin's browser session reads the p75 per screen
 * over the last 7 days. Kept off the OAuth and MCP surfaces on purpose.
 */
export async function vitalsRoutes(
  app: FastifyInstance,
  deps: { db: Db; now?: () => number },
): Promise<void> {
  const { db, now = Date.now } = deps;
  applyPolicy(app, "session");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["vitals"];

  r.post(
    "/api/vitals",
    {
      schema: {
        tags,
        summary: "Store the Web Vitals of one page view",
        body: batchSchema,
        response: {
          200: z.object({ stored: z.number().int() }),
          ...errors,
        },
      },
    },
    async (request) => {
      const at = new Date(now()).toISOString();
      const insert = db.prepare(
        "insert into web_vitals (created_at, screen, metric, value) values (?, ?, ?, ?)",
      );
      db.transaction(() => {
        purgeExpiredVitals(db, now());
        for (const metric of request.body.metrics) {
          insert.run(at, request.body.screen, metric.name, metric.value);
        }
      })();
      return { stored: request.body.metrics.length };
    },
  );

  r.get(
    "/api/admin/vitals",
    {
      config: { policy: "super-admin-session" },
      schema: {
        tags,
        summary: "p75 of INP, LCP and CLS per screen over the last 7 days",
        response: {
          200: z.array(summarySchema),
          ...errors,
        },
      },
    },
    async () => {
      purgeExpiredVitals(db, now());
      const since = new Date(now() - VITALS_WINDOW_MS).toISOString();
      const rows = db
        .prepare(
          "select screen, metric, value from web_vitals where created_at >= ? order by screen, metric",
        )
        .all(since) as {
        screen: string;
        metric: string;
        value: number;
      }[];
      const byScreen = new Map<
        string,
        Record<MetricName, number[]> & { samples: number }
      >();
      for (const row of rows) {
        if (!isMetric(row.metric)) continue;
        let bucket = byScreen.get(row.screen);
        if (!bucket) {
          bucket = { INP: [], LCP: [], CLS: [], samples: 0 };
          byScreen.set(row.screen, bucket);
        }
        bucket[row.metric].push(row.value);
        bucket.samples += 1;
      }
      return [...byScreen.entries()]
        .map(([screen, values]) => ({
          screen,
          inp: values.INP.length > 0 ? p75(values.INP) : null,
          lcp: values.LCP.length > 0 ? p75(values.LCP) : null,
          cls: values.CLS.length > 0 ? p75(values.CLS) : null,
          samples: values.samples,
        }))
        .sort((a, b) => a.screen.localeCompare(b.screen));
    },
  );
}
