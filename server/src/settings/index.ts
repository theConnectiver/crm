import type { FastifyInstance } from "fastify";
import { autoReplyRoutes } from "./autoReply.ts";
import { sessionRoutes } from "./sessions.ts";
import type { SettingsDeps } from "./shared.ts";
import { signatureRoutes } from "./signature.ts";
import { sieveRoutes } from "./sieve.ts";

/** Settings routes (`/api/settings/*`): signature, auto-reply, filters, sessions. */
export async function settingsRoutes(
  app: FastifyInstance,
  deps: SettingsDeps,
): Promise<void> {
  await app.register(signatureRoutes, deps);
  await app.register(autoReplyRoutes, deps);
  await app.register(sieveRoutes, deps);
  await app.register(sessionRoutes, deps);
}
