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
  // The API description: public so a client can discover the API (MCP-1/2).
  "GET /openapi.json",
  // OAuth 2.1 authorization server (oauth/routes.ts). The consent routes read
  // the session cookie themselves (a browser page, not an API call); the token,
  // registration and revocation endpoints take no cookie, and the codes and
  // tokens they handle are the credentials.
  "GET /.well-known/oauth-authorization-server",
  "GET /.well-known/oauth-protected-resource",
  "GET /.well-known/oauth-protected-resource/mcp",
  "GET /.well-known/oauth-protected-resource/api",
  "GET /oauth/authorize",
  "GET /oauth/consent",
  "POST /oauth/consent",
  "POST /oauth/token",
  "POST /oauth/register",
  "POST /oauth/revoke",
  "OPTIONS /oauth/token",
  "OPTIONS /oauth/register",
  "OPTIONS /oauth/revoke",
  "OPTIONS /.well-known/oauth-authorization-server",
  "OPTIONS /.well-known/oauth-protected-resource",
  "OPTIONS /.well-known/oauth-protected-resource/mcp",
  "OPTIONS /.well-known/oauth-protected-resource/api",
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
