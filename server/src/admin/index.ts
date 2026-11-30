import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { dkimRoutes } from "./dkim.ts";
import { domainRoutes } from "./domains.ts";

/** Administration routes (`/api/admin/*`), all behind the "super-admin" policy. */
export async function adminRoutes(
  app: FastifyInstance,
  deps: { db: Db; actorOf: (request: FastifyRequest) => string | null },
): Promise<void> {
  await app.register(domainRoutes, deps);
  await app.register(dkimRoutes, deps);
}
