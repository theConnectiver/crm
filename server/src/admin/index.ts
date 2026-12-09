import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../db/open.ts";
import { accountRoutes } from "./accounts.ts";
import { aliasRoutes } from "./aliases.ts";
import { dkimRoutes } from "./dkim.ts";
import { dnsRoutes, type DnsResolver } from "./dns.ts";
import { domainRoutes } from "./domains.ts";
import { listRoutes } from "./lists.ts";
import { queueRoutes } from "./queue.ts";
import { roleRoutes } from "./roles.ts";
import { todoRoutes } from "./todo.ts";

/** Administration routes (`/api/admin/*`), all behind the "super-admin" policy. */
export async function adminRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
    superAdminEmail: string;
    /** Resolver of the DNS check; defaults to the system resolver. */
    dnsResolver?: DnsResolver;
  },
): Promise<void> {
  await app.register(domainRoutes, deps);
  await app.register(dkimRoutes, deps);
  await app.register(accountRoutes, deps);
  // SV-Server
  await app.register(dnsRoutes, { dnsResolver: deps.dnsResolver });
  await app.register(aliasRoutes, deps);
  await app.register(listRoutes, deps);
  await app.register(queueRoutes, deps);
  await app.register(todoRoutes);
  // CRM-7
  await app.register(roleRoutes, deps);
}
