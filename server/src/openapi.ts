import type { FastifyInstance, RouteOptions } from "fastify";
import { z } from "zod";

const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);
const AUTO_METHODS = new Set(["HEAD", "OPTIONS"]);

export type RouteRecord = {
  method: string;
  url: string;
  schema: RouteOptions["schema"];
  /** Read when asked: a plugin hook may set it after this one ran. */
  readonly config: RouteOptions["config"];
};

/**
 * Record every route as it is registered. Call it before registering routes;
 * the hook then also sees routes added later, such as a fixture in a test.
 */
export function trackRoutes(app: FastifyInstance): RouteRecord[] {
  const routes: RouteRecord[] = [];
  app.addHook("onRoute", (route) => {
    for (const method of [route.method].flat()) {
      routes.push({
        method,
        url: route.url,
        schema: route.schema,
        get config() {
          return route.config;
        },
      });
    }
  });
  return routes;
}

/**
 * Contract rule: every route declares a response schema; routes with a path
 * parameter declare `params`; routes that take a body declare `body`.
 * Returns one line per violation.
 */
export function findSchemaViolations(routes: readonly RouteRecord[]): string[] {
  const violations: string[] = [];
  for (const { method, url, schema } of routes) {
    if (AUTO_METHODS.has(method)) continue;
    const label = `${method} ${url}`;
    const s = (schema ?? {}) as Record<string, unknown>;
    if (!s["response"] || Object.keys(s["response"] as object).length === 0) {
      violations.push(`${label}: no response schema`);
    }
    if (/[:*]/.test(url) && !s["params"]) {
      violations.push(`${label}: path parameter without params schema`);
    }
    if (BODY_METHODS.has(method) && !s["body"]) {
      violations.push(`${label}: no body schema`);
    }
  }
  return violations;
}

/** Publish the generated OpenAPI 3.1 document at GET /openapi.json. */
export function registerOpenApi(app: FastifyInstance): void {
  app.get(
    "/openapi.json",
    {
      // Public (auth/allowlist.ts): any client may read the API description.
      schema: {
        security: [],
        summary: "OpenAPI 3.1 description of this API",
        response: { 200: z.record(z.string(), z.unknown()) },
      },
    },
    async () => app.swagger() as Record<string, unknown>,
  );
}
