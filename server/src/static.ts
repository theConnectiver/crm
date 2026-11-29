import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { FastifyPluginAsync } from "fastify";

/** Serve the built front. Unknown browser routes fall back to index.html. */
export const staticRoutes: FastifyPluginAsync<{ root: string }> = async (
  app,
  { root },
) => {
  await app.register(fastifyStatic, { root: resolve(root), wildcard: true });
  app.decorate("serveSpa", (reply) => reply.code(200).sendFile("index.html"));
};

// Not encapsulated: the not-found handler on the root instance must see `serveSpa`.
(staticRoutes as unknown as Record<symbol, boolean>)[
  Symbol.for("skip-override")
] = true;
