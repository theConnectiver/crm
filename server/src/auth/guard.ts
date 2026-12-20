import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { HttpError, isServerPath } from "../errors.ts";
import { safeEqual } from "./secrets.ts";
import { SESSION_COOKIE, readCookie } from "./session.ts";
import type { TokenScope } from "./tokens.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { isMutation, isSameSiteMutation } from "../security/csrf.ts";
import type { RateLimiter } from "../security/rate-limit.ts";
import { isMintedActor, issueActor, type Actor } from "./actor.ts";
import { isAllowlisted } from "./allowlist.ts";
import {
  POLICIES,
  isPolicyName,
  type Policy,
  type PolicyName,
} from "./policy.ts";
import { findUserByAccountId, findUserByEmail } from "./users.ts";
import {
  isEntityRoute,
  isRoleChecked,
  accessOf,
  requirementsFor,
  satisfiesRequirement,
  type Access,
} from "./roles.ts";
import type { FeedTokenStore } from "./feed-tokens.ts";
import type { BookingTokenStore } from "./booking-tokens.ts";
import { ACCESS_PREFIX } from "../oauth/store.ts";
import {
  isOAuthScope,
  satisfies,
  scopeFor,
  type OAuthScope,
} from "../oauth/scopes.ts";
import {
  MCP_BRIDGE_HEADER,
  MCP_BRIDGE_SECRET,
  audienceServes,
} from "../oauth/resource.ts";
import { resourceMetadataUrl, publicOrigin } from "../oauth/routes.ts";

export type Principal =
  | {
      kind: "session";
      subject: string;
      email: string;
      /** Set when the caller is an OAuth access token acting as this user. */
      oauth?: {
        clientId: string;
        grantId: number;
        userId: number;
        scopes: OAuthScope[];
      };
    }
  | {
      kind: "token";
      id: number;
      scope: TokenScope;
      domains: string[] | null;
    }
  | { kind: "feed"; accountId: string }
  | { kind: "booking"; accountId: string };

declare module "fastify" {
  interface FastifyContextConfig {
    /** Reachable without credentials: the front's own files. */
    public?: boolean;
  }
  interface FastifyRequest {
    /** Who the guard let in. Unset on allowlisted routes. */
    principal?: Principal;
    /** Produced by the guard for a session; unset for a token. */
    actor?: Actor;
    /** Rights of the user's role (CRM-7). Unset for a token or an allowlisted route. */
    access?: Access;
  }
}

/**
 * The Actor of an operator command (the book migration): a super-admin that
 * is not a CRM user, accepted by the "operator" policy, which has no HTTP route.
 */
export function authorizeOperator(): Actor {
  void POLICIES.operator;
  return issueActor({ subject: "operator", role: "super-admin" });
}

/** The Actor of the Web Push scheduler: a background job with no request. */
export function authorizePushPoller(): Actor {
  void POLICIES["push-poller"];
  return issueActor({ subject: "push-poller", role: "user" });
}

/** The Actor of the invitation scanner (INT-3): a background job with no request. */
export function authorizeIntakeScanner(): Actor {
  void POLICIES["intake-scanner"];
  return issueActor({ subject: "intake-scanner", role: "user" });
}

/** The Actor of the mail feed worker (mail/index/): writes the private index; no request, no HTTP route. */
export function authorizeMailIndexer(): Actor {
  void POLICIES["mail-indexer"];
  return issueActor({ subject: "mail-indexer", role: "user" });
}

/** True for an Actor minted by `authorizeMailIndexer`. */
export function isMailIndexerActor(value: unknown): boolean {
  return isMintedActor(value) && value.subject === "mail-indexer";
}

/** The Actor of the calendar feed worker (calendar/): writes the private event index; no request, no HTTP route. */
export function authorizeCalendarIndexer(): Actor {
  void POLICIES["calendar-indexer"];
  return issueActor({ subject: "calendar-indexer", role: "user" });
}

/** True for an Actor minted by `authorizeCalendarIndexer`. */
export function isCalendarIndexerActor(value: unknown): boolean {
  return isMintedActor(value) && value.subject === "calendar-indexer";
}

/**
 * Allowlisted by name (auth/allowlist.ts) or by being the front's own
 * fallback: with the front served, an unknown path outside /api and /auth gets
 * the shell or a plain 404.
 */
function isOpen(app: FastifyInstance, request: FastifyRequest): boolean {
  const { method, routeOptions } = request;
  if (isAllowlisted(method, routeOptions.url ?? "", routeOptions.config)) {
    return true;
  }
  return (
    request.is404 && app.hasDecorator("serveSpa") && !isServerPath(request.url)
  );
}

/** Name recorded in the audit log for who made a change. */
export function actorOf(request: FastifyRequest): string | null {
  const p = request.principal;
  if (!p) return null;
  if (p.kind === "feed") return `feed:${p.accountId}`;
  if (p.kind === "booking") return `booking:${p.accountId}`;
  if (p.kind === "session") {
    return p.oauth
      ? `oauth:${p.oauth.clientId}:${p.email}`
      : `session:${p.email}`;
  }
  return `token:${p.id}`;
}

/**
 * Domain of an /api route: the entity of /api/:entity, else the first segment
 * after /api. A key limited to some domains reaches nothing else.
 */
function domainOf(request: FastifyRequest): string | undefined {
  const url = request.routeOptions.url ?? "";
  if (url.startsWith("/api/:entity")) {
    const entity = (request.params as { entity?: unknown } | undefined)?.entity;
    return typeof entity === "string" ? entity : undefined;
  }
  return /^\/api\/([^/]+)/.exec(url)?.[1];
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
  deps: {
    config: Config;
    db: Db;
    failures: RateLimiter;
    feedTokens: FeedTokenStore;
    bookingTokens: BookingTokenStore;
    /** Requests per minute for one OAuth client acting as one user. */
    oauthLimiter: RateLimiter;
  },
): void {
  const { config, db, failures, feedTokens, bookingTokens, oauthLimiter } =
    deps;

  // Role rights (CRM-7): a session and an OAuth token both act as their user,
  // so both go through the user's role on every route; a token never gets more.
  function enforceRole(
    request: FastifyRequest,
    email: string,
    policyName: PolicyName | undefined,
  ): void {
    const access = accessOf(db, email);
    if (!access) return;
    request.access = access;
    if (access.superAdmin || request.is404) return;
    const url = request.routeOptions.url ?? "";
    if (!isRoleChecked(request.method, url, policyName)) return;
    const entity = (request.params as { entity?: unknown } | undefined)?.entity;
    const needs = requirementsFor(request.method, url, entity, policyName);
    const allRows = !isEntityRoute(url);
    if (!needs.every((need) => satisfiesRequirement(access, need, allRows))) {
      throw new HttpError(403, "Your role does not allow this.");
    }
  }

  // MCP clients find the authorization server from this challenge (RFC 9728).
  const challenge = (request: FastifyRequest, extra = "") =>
    `Bearer ${extra ? `${extra}, ` : ""}resource_metadata="${resourceMetadataUrl(publicOrigin(config, request))}"`;

  function fail(
    request: FastifyRequest,
    reply: FastifyReply,
    extra = "",
  ): never {
    void reply.header("www-authenticate", challenge(request, extra));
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
    if (isOpen(app, request)) return;

    const blocked = failures.blocked(request.ip);
    if (blocked) tooMany(reply, blocked.retryAfterSeconds);

    // A route with no policy is a bug: refused after authentication, so an
    // unknown path (404) behaves like any other and a missing policy is not a hole.
    const declared = request.routeOptions.config?.policy;
    const policyName: PolicyName | undefined = request.is404
      ? "session-or-token"
      : isPolicyName(declared)
        ? declared
        : undefined;
    const policy = policyName ? POLICIES[policyName] : undefined;
    const noPolicy = () => {
      throw new HttpError(403, "This route has no access policy.");
    };

    // "ics-feed-token": the secret in the URL decides alone; a cookie or a
    // Bearer header sent along is ignored. Wrong, revoked or orphaned: 404.
    if (policy && "feedToken" in policy && !request.is404) {
      const params = request.params as Record<string, unknown> | undefined;
      const secret = params?.token;
      const accountId =
        typeof secret === "string" ? feedTokens.verify(secret) : undefined;
      const user = accountId && findUserByAccountId(db, accountId);
      if (!accountId || !user || user.disabled) {
        const { allowed, retryAfterSeconds } = failures.hit(request.ip);
        if (!allowed) tooMany(reply, retryAfterSeconds);
        throw new HttpError(404, "Not found.");
      }
      request.principal = { kind: "feed", accountId };
      request.actor = issueActor({ subject: accountId, role: "user" });
      return;
    }

    // "booking-token": same idea for the public booking link; the owner's
    // account comes from the link, never from the request.
    if (policy && "bookingToken" in policy && !request.is404) {
      const params = request.params as Record<string, unknown> | undefined;
      const secret = params?.token;
      const link =
        typeof secret === "string" ? bookingTokens.verify(secret) : undefined;
      const user = link && findUserByAccountId(db, link.accountId);
      if (!link || !user || user.disabled) {
        const { allowed, retryAfterSeconds } = failures.hit(request.ip);
        if (!allowed) tooMany(reply, retryAfterSeconds);
        throw new HttpError(404, "Not found.");
      }
      request.principal = { kind: "booking", accountId: link.accountId };
      request.actor = issueActor({ subject: link.accountId, role: "user" });
      return;
    }

    const authorization = request.headers.authorization;
    if (authorization !== undefined) {
      // A presented Bearer decides alone: no fallback to the cookie.
      const secret = BEARER.exec(authorization)?.[1];
      const serviceToken = config.stalwartServiceToken;
      if (secret && serviceToken && safeEqual(secret, serviceToken)) {
        return fail(request, reply);
      }
      if (secret?.startsWith(ACCESS_PREFIX)) {
        const access = app.oauth.verifyAccess(secret);
        // A token bound to another audience is not for this surface (RFC 8707):
        // /api direct, or /mcp and the routes its tools call in process.
        const bridge = request.headers[MCP_BRIDGE_HEADER];
        const surface =
          typeof bridge === "string" && safeEqual(bridge, MCP_BRIDGE_SECRET)
            ? "mcp"
            : "api";
        const origin = publicOrigin(config, request);
        if (!access) return fail(request, reply, 'error="invalid_token"');
        if (!audienceServes(access.resource, origin, surface)) {
          // Valid token, wrong surface: say which resource to re-consent with.
          const base = origin.replace(/\/+$/, "");
          return fail(
            request,
            reply,
            `error="invalid_token", error_description="token audience does not cover ${surface}; authorize again with resource=${base}/${surface}"`,
          );
        }
        if (!policy) return noPolicy();
        if (!(policy as Policy).oauth) {
          void reply.header(
            "www-authenticate",
            challenge(request, 'error="insufficient_scope"'),
          );
          throw new HttpError(
            403,
            "insufficient_scope: this route needs a browser session.",
          );
        }
        const limit = oauthLimiter.hit(`${access.clientId}:${access.userId}`);
        if (!limit.allowed) tooMany(reply, limit.retryAfterSeconds);
        const url = request.routeOptions.url ?? "";
        const entity = (request.params as { entity?: unknown } | undefined)
          ?.entity;
        let scopeEntity = typeof entity === "string" ? entity : undefined;
        let undoAction: string | undefined;
        if (url === "/api/undo/:auditId") {
          const auditId = Number(
            (request.params as { auditId?: unknown } | undefined)?.auditId,
          );
          const audit = db
            .prepare("select entity, action from audit_log where id = ?")
            .get(auditId) as { entity: string; action: string } | undefined;
          scopeEntity = audit?.entity;
          undoAction = audit?.action;
        }
        const needs = request.is404
          ? undefined
          : scopeFor(request.method, url, scopeEntity, undoAction);
        const missing = needs?.all.filter((n) => !satisfies(access.scopes, n));
        // A route that names no particular scope (`any`) still refuses a token
        // that holds no granted scope at all: 403 here, in the guard, before
        // any long-poll wait (the agent events feed).
        const scopeLess =
          needs?.any === true &&
          !access.scopes.some((s) => isOAuthScope(s));
        if (!needs || missing!.length > 0 || scopeLess) {
          const wanted = (needs ? missing! : []).join(" ");
          void reply.header(
            "www-authenticate",
            challenge(request, `error="insufficient_scope", scope="${wanted}"`),
          );
          throw new HttpError(
            403,
            !needs
              ? "insufficient_scope: no scope covers this route."
              : scopeLess
                ? "insufficient_scope: this token holds no granted scope."
                : `insufficient_scope: this token lacks ${wanted}.`,
          );
        }
        // An OAuth token acts as ITS user. It is the super-admin only when the
        // user is the super-admin, the grant carries an admin scope AND the
        // route is an administration route (policy role). On every other route
        // it is a plain user, so a token never reads another user's mailbox:
        // the browser session alone has the super-admin's cross-mailbox view.
        const hasAdmin =
          access.scopes.includes("admin:read") ||
          access.scopes.includes("admin:write");
        const role =
          access.role === "super-admin" &&
          hasAdmin &&
          "role" in policy &&
          policy.role === "super-admin"
            ? "super-admin"
            : "user";
        if ("role" in policy && policy.role !== role) {
          throw new HttpError(
            403,
            "insufficient_scope: this route is reserved to the super-admin.",
          );
        }
        const { accountParam } = policy as Policy;
        if (accountParam !== undefined && role !== "super-admin") {
          const params = request.params as Record<string, unknown> | undefined;
          const wanted = params?.[accountParam];
          if (typeof wanted !== "string" || wanted !== access.accountId) {
            throw new HttpError(403, "This account is not yours.");
          }
        }
        const identity = { subject: access.accountId, email: access.email };
        request.session = identity;
        request.principal = {
          kind: "session",
          ...identity,
          oauth: {
            clientId: access.clientId,
            grantId: access.grantId,
            userId: access.userId,
            scopes: access.scopes,
          },
        };
        request.actor = issueActor({ subject: access.accountId, role });
        enforceRole(request, access.email, policyName);
        return;
      }
      const token = secret ? app.tokens.verify(secret) : undefined;
      if (!token) return fail(request, reply);
      if (!policy) return noPolicy();
      if (!policy.token) return fail(request, reply);
      request.principal = { kind: "token", ...token };
      if (
        token.scope === "read" &&
        request.method !== "GET" &&
        request.method !== "HEAD"
      ) {
        throw new HttpError(403, "This token is read-only.");
      }
      if (token.domains !== null) {
        const domain = domainOf(request);
        if (domain === undefined || !token.domains.includes(domain)) {
          throw new HttpError(403, "This token has no right on this domain.");
        }
      }
      return;
    }

    const session = app.sessions.touch(
      readCookie(request.headers.cookie, SESSION_COOKIE),
    );
    if (!session) return fail(request, reply);
    if (!policy) return noPolicy();
    if (!policy.session) return fail(request, reply);
    request.session = session;
    request.principal = { kind: "session", ...session };
    const user = findUserByEmail(db, session.email);
    // A session is only valid for a CRM user that exists and is not disabled.
    if (!user || user.disabled) return fail(request, reply);
    const { role } = user;
    if ("role" in policy && policy.role !== role) {
      throw new HttpError(403, "This route is reserved to the super-admin.");
    }
    const { accountParam } = policy as Policy;
    if (accountParam !== undefined && role !== "super-admin") {
      const params = request.params as Record<string, unknown> | undefined;
      const wanted = params?.[accountParam];
      if (typeof wanted !== "string" || wanted !== user.stalwartAccountId) {
        throw new HttpError(403, "This account is not yours.");
      }
    }
    request.actor = issueActor({ subject: session.subject, role });
    enforceRole(request, session.email, policyName);
  });
}
