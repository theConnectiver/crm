import Fastify from "fastify";
import swagger from "@fastify/swagger";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { z } from "zod";
import type { Config } from "./config.ts";
import type { Db } from "./db/open.ts";
import {
  REDACT_PATHS,
  createMaskingStream,
  type LogDestination,
} from "./logging.ts";
import { registerErrorHandler } from "./errors.ts";
import { setupAuth } from "./auth/routes.ts";
import { createEgressFetch } from "./net/egress.ts";
import { registerOpenApi, trackRoutes, type RouteRecord } from "./openapi.ts";
import { recordsRoutes } from "./records/routes.ts";
import { staticRoutes } from "./static.ts";
import { viewsRoutes } from "./records/views-routes.ts";

/** Largest accepted request body; bigger ones get 413. */
export const BODY_LIMIT_BYTES = 1024 * 1024;

export type AppDeps = {
  config: Config;
  db: Db;
  /** Log sink; defaults to stdout. Tests pass a capturing sink. */
  logSink?: (line: string) => void;
  /** Clock in ms, replaceable in tests (session idle timeout). */
  now?: () => number;
};

export async function buildApp({
  config,
  db,
  logSink,
  now = Date.now,
}: AppDeps) {
  const stream: LogDestination = createMaskingStream(
    config.secretValues,
    logSink,
  );
  const app = Fastify({
    bodyLimit: BODY_LIMIT_BYTES,
    logger: {
      level: config.logLevel,
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      stream,
      serializers: {
        // The callback URL carries the one-time code and state: log the path only.
        req: (req) => ({
          method: req.method,
          url: req.url?.split("?")[0],
          host: req.headers?.host,
        }),
      },
    },
  }).withTypeProvider<ZodTypeProvider>();

  const routes = trackRoutes(app);
  app.decorate("routeTable", routes);
  registerErrorHandler(app);

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: { openapi: "3.1.0", info: { title: "CRM API", version: "0.1.0" } },
    transform: jsonSchemaTransform,
  });

  app.decorate(
    "egressFetch",
    createEgressFetch({ allowedHosts: config.egressAllowedHosts }),
  );

  await setupAuth(app, { config, db, now });

  app.get(
    "/healthz",
    {
      schema: {
        response: { 200: z.object({ status: z.literal("ok") }) },
      },
    },
    async () => {
      db.prepare("select 1").get();
      return { status: "ok" as const };
    },
  );

  await app.register(recordsRoutes, { db });
  await app.register(viewsRoutes, { db });
  registerOpenApi(app);
  if (config.staticDir)
    await app.register(staticRoutes, { root: config.staticDir });

  return app;
}

declare module "fastify" {
  interface FastifyInstance {
    egressFetch: typeof fetch;
    /** Every registered route, for the OpenAPI contract test. */
    routeTable: RouteRecord[];
    /** Present only when STATIC_DIR is set: sends the front's index.html. */
    serveSpa: (
      reply: import("fastify").FastifyReply,
    ) => import("fastify").FastifyReply;
  }
}
