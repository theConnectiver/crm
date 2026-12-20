import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { certificateRoutes } from "./certificates.ts";
import { logRoutes } from "./logs.ts";
import { reportRoutes } from "./reports.ts";
import { restoreDrillRoutes } from "./restoreDrills.ts";
import { spamRoutes } from "./spam.ts";
import { spamListRoutes } from "./spamLists.ts";

/**
 * Antispam and system server functions (SV-System), all behind the
 * "super-admin" policy: spam thresholds and learning, allow and block lists,
 * DMARC and TLS-RPT reports, server logs, certificates. Mounted from app.ts.
 *
 * Not here, because Stalwart 1.2.1 has no administration object for it:
 * backups status (see the SV-System pull request).
 */
export async function systemAdminRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
  },
): Promise<void> {
  await app.register(spamRoutes, deps);
  await app.register(spamListRoutes, deps);
  await app.register(reportRoutes);
  await app.register(logRoutes);
  await app.register(certificateRoutes);
  await app.register(restoreDrillRoutes, deps);
}
