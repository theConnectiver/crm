import type { FastifyInstance } from "fastify";
import {
  createFeedTokenStore,
  type FeedTokenStore,
} from "../auth/feed-tokens.ts";
import {
  createBookingTokenStore,
  type BookingTokenStore,
} from "../auth/booking-tokens.ts";
import { createOAuthStore, type OAuthStore } from "../oauth/store.ts";
import { createTokenStore, type TokenStore } from "../auth/tokens.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { registerGuard, tooMany } from "../auth/guard.ts";
import { registerSecurityHeaders } from "./headers.ts";
import { createRateLimiter } from "./rate-limit.ts";

export { actorOf } from "../auth/guard.ts";

export type RateLimitSettings = {
  /** Requests per minute and client address, any route but /healthz. */
  requestsPerMinute: number;
  /** Rejected credentials per minute and address before it gets 429. */
  authFailuresPerMinute: number;
  /** Login starts and callbacks per minute and address. */
  loginPerMinute: number;
  /** Login attempts per account and per address in 15 minutes (11th is refused). */
  loginAttempts: number;
  /** Requests per minute for one OAuth client acting as one user (on top of the per-address limit). */
  oauthRequestsPerMinute: number;
};

export const DEFAULT_RATE_LIMITS: RateLimitSettings = {
  requestsPerMinute: 300,
  authFailuresPerMinute: 20,
  loginPerMinute: 20,
  loginAttempts: 10,
  oauthRequestsPerMinute: 300,
};

const LOGIN_ROUTES = new Set(["/api/auth/login"]);
const WINDOW_MS = 60_000;

declare module "fastify" {
  interface FastifyInstance {
    tokens: TokenStore;
    /** OAuth clients, grants and tokens (oauth/). */
    oauth: OAuthStore;
    /** Secret tokens of the read-only ICS feed (CA6). */
    feedTokens: FeedTokenStore;
    /** Secret tokens of the public booking link (CAL-2). */
    bookingTokens: BookingTokenStore;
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
  const oauthLimiter = make(limits.oauthRequestsPerMinute);

  app.decorate("tokens", createTokenStore(deps.db, deps.now));
  app.decorate("oauth", createOAuthStore(deps.db, deps.now));
  const feedTokens = createFeedTokenStore(deps.db, deps.now);
  app.decorate("feedTokens", feedTokens);
  const bookingTokens = createBookingTokenStore(deps.db, deps.now);
  app.decorate("bookingTokens", bookingTokens);

  registerSecurityHeaders(app);

  app.addHook("onRequest", async (request, reply) => {
    const route = request.routeOptions.url ?? "";
    if (route === "/healthz") return;
    // Built front files (public, immutable) are not API calls: the front is
    // split into many chunks and the service worker pre-caches them all, which
    // would otherwise spend the per-address budget before the API is called.
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      request.url.startsWith("/assets/")
    )
      return;
    // The live event stream is one long-lived connection per tab (capped per
    // user by the event bus), opened again on every page load: it is not a
    // request burst, and counting it starves the API calls of a normal session.
    if (request.method === "GET" && route === "/api/events") return;
    const counts = [requests.hit(request.ip)];
    if (LOGIN_ROUTES.has(route)) counts.push(logins.hit(request.ip));
    const over = counts.find((c) => !c.allowed);
    if (over) tooMany(reply, over.retryAfterSeconds);
  });

  registerGuard(app, {
    config: deps.config,
    db: deps.db,
    failures,
    feedTokens,
    bookingTokens,
    oauthLimiter,
  });
}
