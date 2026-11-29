import type { FastifyInstance } from "fastify";
import { createTokenStore, type TokenStore } from "../auth/tokens.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { registerGuard, tooMany } from "./guard.ts";
import { registerSecurityHeaders } from "./headers.ts";
import { createRateLimiter } from "./rate-limit.ts";

export { actorOf } from "./guard.ts";

export type RateLimitSettings = {
  /** Requests per minute and client address, any route but /healthz. */
  requestsPerMinute: number;
  /** Rejected credentials per minute and address before it gets 429. */
  authFailuresPerMinute: number;
  /** Login starts and callbacks per minute and address. */
  loginPerMinute: number;
};

export const DEFAULT_RATE_LIMITS: RateLimitSettings = {
  requestsPerMinute: 300,
  authFailuresPerMinute: 20,
  loginPerMinute: 20,
};

const LOGIN_ROUTES = new Set(["/auth/login", "/auth/callback"]);
const WINDOW_MS = 60_000;

declare module "fastify" {
  interface FastifyInstance {
    tokens: TokenStore;
  }
}

/**
 * Call directly (not via register) and before any route: Fastify applies a
 * hook only to routes added after it. Needs `app.sessions` at request time.
 */
export function registerSecurity(
  app: FastifyInstance,
  deps: {
    config: Config;
    db: Db;
    now: () => number;
    rateLimits?: Partial<RateLimitSettings>;
  },
): void {
  const limits = { ...DEFAULT_RATE_LIMITS, ...deps.rateLimits };
  const make = (max: number) =>
    createRateLimiter({ max, windowMs: WINDOW_MS, now: deps.now });
  const requests = make(limits.requestsPerMinute);
  const logins = make(limits.loginPerMinute);
  const failures = make(limits.authFailuresPerMinute);

  app.decorate("tokens", createTokenStore(deps.db, deps.now));

  registerSecurityHeaders(app);

  app.addHook("onRequest", async (request, reply) => {
    const route = request.routeOptions.url ?? "";
    if (route === "/healthz") return;
    const counts = [requests.hit(request.ip)];
    if (LOGIN_ROUTES.has(route)) counts.push(logins.hit(request.ip));
    const over = counts.find((c) => !c.allowed);
    if (over) tooMany(reply, over.retryAfterSeconds);
  });

  registerGuard(app, { config: deps.config, failures });
}
