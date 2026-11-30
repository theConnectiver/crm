import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { HttpError } from "../errors.ts";
import { safeEqual } from "../auth/oidc.ts";
import { SESSION_COOKIE, readCookie } from "../auth/session.ts";
import type { TokenScope } from "../auth/tokens.ts";
import type { Config } from "../config.ts";
import { isServerPath } from "../errors.ts";
import { isMutation, isSameSiteMutation } from "./csrf.ts";
import type { RateLimiter } from "./rate-limit.ts";

export type Principal =
  | { kind: "session"; subject: string; email: string }
  | { kind: "token"; id: number; scope: TokenScope };

declare module "fastify" {
  interface FastifyContextConfig {
    /** Reachable without credentials: the front's own files. */
    public?: boolean;
  }
  interface FastifyRequest {
    /** Who the guard let in. Unset on public routes. */
    principal?: Principal;
  }
}

/**
 * Routes reachable without credentials. Everything else is refused with 401
 * unless it carries a live session cookie or an API token, so a route added
 * later is protected by default. The `/auth/*` routes check the session
 * themselves where they need one.
 */
export const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
  "/healthz",
  "/openapi.json",
  "/auth/login",
  "/api/auth/login",
  "/auth/callback",
  "/auth/logout",
  "/auth/session",
  "/auth/tokens",
  "/auth/tokens/:id",
]);

/**
 * Public by declaration (`config: { public: true }`, set on the front's
 * routes) or by being the front's own fallback: with the front served, an
 * unknown path outside /api and /auth gets the shell or a plain 404.
 */
function isPublic(app: FastifyInstance, request: FastifyRequest): boolean {
  if (PUBLIC_ROUTES.has(request.routeOptions.url ?? "")) return true;
  if (request.routeOptions.config?.public === true) return true;
  return (
    request.is404 && app.hasDecorator("serveSpa") && !isServerPath(request.url)
  );
}

/** Name recorded in the audit log for who made a change. */
export function actorOf(request: FastifyRequest): string | null {
  const p = request.principal;
  if (!p) return null;
  return p.kind === "session" ? `session:${p.email}` : `token:${p.id}`;
}

const BEARER = /^Bearer ([^\s]+)$/i;

function unauthenticated(): never {
  throw new HttpError(401, "Authentication required.");
}

export function tooMany(reply: FastifyReply, retryAfterSeconds: number): never {
  void reply.header("retry-after", String(retryAfterSeconds));
  throw new HttpError(429, "Too many requests. Try again later.");
}

export function registerGuard(
  app: FastifyInstance,
  deps: { config: Config; failures: RateLimiter },
): void {
  const { config, failures } = deps;

  function fail(request: FastifyRequest, reply: FastifyReply): never {
    void reply.header("www-authenticate", "Bearer");
    const { allowed, retryAfterSeconds } = failures.hit(request.ip);
    if (!allowed) tooMany(reply, retryAfterSeconds);
    return unauthenticated();
  }

  // CSRF: a cookie is ambient authority, so a mutation that rides on one must
  // come from this site. A Bearer header cannot be added cross-site without a
  // CORS preflight, which this server never allows, so a Bearer request is
  // exempt, except on /auth/* where the cookie itself is what acts (logout,
  // token management): there a cookie present is always checked.
  app.addHook("onRequest", async (request) => {
    if (
      isMutation(request) &&
      (!request.headers.authorization || request.url.startsWith("/auth/")) &&
      readCookie(request.headers.cookie, SESSION_COOKIE) !== undefined &&
      !isSameSiteMutation(request)
    ) {
      throw new HttpError(403, "Cross-site request refused.");
    }
  });

  app.addHook("onRequest", async (request, reply) => {
    if (isPublic(app, request)) return;

    const blocked = failures.blocked(request.ip);
    if (blocked) tooMany(reply, blocked.retryAfterSeconds);

    const authorization = request.headers.authorization;
    if (authorization !== undefined) {
      // A presented Bearer decides alone: no fallback to the cookie.
      const secret = BEARER.exec(authorization)?.[1];
      const serviceToken = config.stalwartServiceToken;
      if (secret && serviceToken && safeEqual(secret, serviceToken)) {
        return fail(request, reply);
      }
      const token = secret ? app.tokens.verify(secret) : undefined;
      if (!token) return fail(request, reply);
      request.principal = { kind: "token", ...token };
      if (
        token.scope === "read" &&
        request.method !== "GET" &&
        request.method !== "HEAD"
      ) {
        throw new HttpError(403, "This token is read-only.");
      }
      return;
    }

    const session = app.sessions.touch(
      readCookie(request.headers.cookie, SESSION_COOKIE),
    );
    if (!session) return fail(request, reply);
    request.session = session;
    request.principal = { kind: "session", ...session };
  });
}
