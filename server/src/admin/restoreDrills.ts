import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Db } from "../db/open.ts";
import { adminErrors } from "./domains.ts";

// Nightly restore drill history (AI-5), read only. Each run restores the
// latest backup into a temporary file, checks its integrity and compares its
// main table row counts with the live database; the outcome is kept in
// `restore_drills` and listed here for the ops status.

const drillSchema = z.object({
  id: z.number().int(),
  ranAt: z.string(),
  /** Backup file the drill restored, null when none was found. */
  backup: z.string().nullable(),
  passed: z.boolean(),
  detail: z.string(),
});

const query = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

type DrillRow = {
  id: number;
  ran_at: string;
  backup: string | null;
  passed: number;
  detail: string;
};

export async function restoreDrillRoutes(
  app: FastifyInstance,
  deps: { db: Db },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const { db } = deps;

  r.get(
    "/api/admin/restore-drills",
    {
      schema: {
        tags: ["admin"],
        summary: "Nightly restore drill results, newest first",
        querystring: query,
        response: { 200: z.array(drillSchema), ...adminErrors },
      },
    },
    async (request) =>
      (
        db
          .prepare(
            "select id, ran_at, backup, passed, detail from restore_drills order by id desc limit ?",
          )
          .all(request.query.limit) as DrillRow[]
      ).map((row) => ({
        id: row.id,
        ranAt: row.ran_at,
        backup: row.backup,
        passed: row.passed === 1,
        detail: row.detail,
      })),
  );
}
