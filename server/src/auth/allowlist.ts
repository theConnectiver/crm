import type { RouteOptions } from "fastify";

/**
 * Routes reachable without credentials, as "METHOD /url". This is the whole
 * list: anything else needs a session or a token and a named policy
 * (auth/policy.ts). Keep it minimal; the route-registry test pins it.
 */
export const ALLOWLIST: ReadonlySet<string> = new Set([
  "GET /healthz",
  // Login by the Stalwart account (R1).
  "POST /api/auth/login",
  // Legacy OIDC login, until R2 removes it.
  "GET /auth/login",
  "GET /auth/callback",
]);

export const routeKey = (method: string, url: string) => `${method} ${url}`;

/**
 * The front's own files (marked `config: { public: true }` by static.ts) must
 * load before anyone can log in. They are static files, never data.
 */
export function isAllowlisted(
  method: string,
  url: string,
  config: RouteOptions["config"],
): boolean {
  return ALLOWLIST.has(routeKey(method, url)) || config?.public === true;
}
