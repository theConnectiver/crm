import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { accountRoutes } from "./accounts.ts";
import { dkimRoutes } from "./dkim.ts";
import { domainRoutes } from "./domains.ts";

/** Administration routes (`/api/admin/*`), all behind the "super-admin" policy. */
export async function adminRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    superAdminEmail: string;
  },
): Promise<void> {
  await app.register(domainRoutes, deps);
  await app.register(dkimRoutes, deps);
  await app.register(accountRoutes, deps);
}
