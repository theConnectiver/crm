// OAuth 2.1 authorization server for MCP clients (RFC 8414, 9728, 7591, 7009,
// PKCE S256 only). See adr/ADR-019-oauth-authorization-server.md.

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { readCookie, SESSION_COOKIE } from "../auth/session.ts";
import { findUserByEmail, type User } from "../auth/users.ts";
import type { Config } from "../config.ts";
import type { Db } from "../db/open.ts";
import { createRateLimiter } from "../security/rate-limit.ts";
import { isSameSiteMutation } from "../security/csrf.ts";
import {
  OAUTH_SCOPES,
  SCOPE_LABELS,
  SUPER_ADMIN_SCOPES,
  parseScopes,
  type OAuthScope,
} from "./scopes.ts";
import { defaultResource, ownResource } from "./resource.ts";
import { consentPage, errorPage, hopPage } from "./pages.ts";

export const OAUTH_PATHS = {
  authorize: "/oauth/authorize",
  consent: "/oauth/consent",
  token: "/oauth/token",
  register: "/oauth/register",
  revoke: "/oauth/revoke",
  asMetadata: "/.well-known/oauth-authorization-server",
  prMetadata: "/.well-known/oauth-protected-resource",
} as const;

/** Paths that answer CORS (no credentials): clients that run in a browser discover and call them. */
export const CORS_PATHS = [
  OAUTH_PATHS.token,
  OAUTH_PATHS.register,
  OAUTH_PATHS.revoke,
  OAUTH_PATHS.asMetadata,
  OAUTH_PATHS.prMetadata,
  `${OAUTH_PATHS.prMetadata}/mcp`,
  `${OAUTH_PATHS.prMetadata}/api`,
] as const;

const REGISTER_PER_MINUTE = 10;
const TOKEN_PER_MINUTE = 60;
const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const PKCE_VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const MAX_STATE = 512;
const MAX_REDIRECT_URIS = 10;

const any = z.any();
const hidden = { hide: true } as const;

/** Public origin: the configured one, else the request's (set API_PUBLIC_URL in production). */
export function publicOrigin(config: Config, request: FastifyRequest): string {
  return config.apiPublicUrl ?? `${request.protocol}://${request.host}`;
}

/** The URL clients are pointed at by `WWW-Authenticate` (RFC 9728 section 5.1). */
export const resourceMetadataUrl = (origin: string) =>
  `${origin}${OAUTH_PATHS.prMetadata}`;

/** https, or http on a loopback host. No fragment, no credentials. */
export function isAllowedRedirectUri(value: string): boolean {
  if (value.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash !== "" || url.username !== "" || url.password !== "")
    return false;
  if (url.protocol === "https:") return true;
  return (
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

type AuthRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | undefined;
  codeChallenge: string;
  scopes: OAuthScope[];
  resource: string | null;
};

type Parsed =
  | { kind: "page"; message: string }
  | {
      kind: "redirect";
      redirectUri: string;
      state: string | undefined;
      error: string;
      description: string;
    }
  | { kind: "ok"; req: AuthRequest };

const READ_SCOPES = OAUTH_SCOPES.filter((s) => s.endsWith(":read"));

/** Rights a user may delegate: the super-admin scopes only go to the super-admin. */
export const offeredScopes = (user: Pick<User, "role">): OAuthScope[] =>
  OAUTH_SCOPES.filter(
    (s) => user.role === "super-admin" || !SUPER_ADMIN_SCOPES.includes(s),
  );

export async function oauthRoutes(
  app: FastifyInstance,
  deps: { db: Db; config: Config; now: () => number },
): Promise<void> {
  const { db, config, now } = deps;
  const store = app.oauth;
  const registerLimit = createRateLimiter({
    max: REGISTER_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  const tokenLimit = createRateLimiter({
    max: TOKEN_PER_MINUTE,
    windowMs: 60_000,
    now,
  });
  const r = app.withTypeProvider<ZodTypeProvider>();

  // Forms are sent as application/x-www-form-urlencoded (consent, token, revoke).
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string", bodyLimit: 16 * 1024 },
    (_request, body, done) => {
      const out: Record<string, string | string[]> = {};
      for (const [key, value] of new URLSearchParams(String(body))) {
        const prior = out[key];
        out[key] =
          prior === undefined
            ? value
            : Array.isArray(prior)
              ? [...prior, value]
              : [prior, value];
      }
      done(null, out);
    },
  );

  app.addHook("onSend", async (request, reply, payload) => {
    const path = request.url.split("?")[0] ?? "";
    if ((CORS_PATHS as readonly string[]).includes(path)) {
      void reply.header("access-control-allow-origin", "*");
    }
    return payload;
  });
  for (const path of CORS_PATHS) {
    r.options(
      path,
      { schema: { ...hidden, response: { 204: z.null() } } },
      async (_request, reply) =>
        reply
          .header("access-control-allow-origin", "*")
          .header("access-control-allow-methods", "GET, POST, OPTIONS")
          .header("access-control-allow-headers", "content-type, authorization")
          .header("access-control-max-age", "600")
          .code(204)
          .send(null),
    );
  }

  const noStore = (reply: FastifyReply) =>
    reply.header("cache-control", "no-store").header("pragma", "no-cache");

  // ---- Metadata -----------------------------------------------------------

  r.get(
    OAUTH_PATHS.asMetadata,
    { schema: { ...hidden, response: { 200: any } } },
    async (request) => {
      const origin = publicOrigin(config, request);
      return {
        issuer: origin,
        authorization_endpoint: `${origin}${OAUTH_PATHS.authorize}`,
        token_endpoint: `${origin}${OAUTH_PATHS.token}`,
        registration_endpoint: `${origin}${OAUTH_PATHS.register}`,
        revocation_endpoint: `${origin}${OAUTH_PATHS.revoke}`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
        revocation_endpoint_auth_methods_supported: ["none"],
        scopes_supported: OAUTH_SCOPES,
        authorization_response_iss_parameter_supported: true,
      };
    },
  );

  const protectedResource = (request: FastifyRequest, path: string) => {
    const origin = publicOrigin(config, request);
    return {
      resource: `${origin}${path}`,
      authorization_servers: [origin],
      scopes_supported: OAUTH_SCOPES,
      bearer_methods_supported: ["header"],
      resource_name: "COSMO CRM",
    };
  };
  // RFC 9728: the metadata of /mcp is at the path-suffixed URL; the bare URL
  // (the one `WWW-Authenticate` names) describes /mcp too. /api is also valid.
  r.get(
    OAUTH_PATHS.prMetadata,
    { schema: { ...hidden, response: { 200: any } } },
    async (request) => protectedResource(request, "/mcp"),
  );
  r.get(
    `${OAUTH_PATHS.prMetadata}/mcp`,
    { schema: { ...hidden, response: { 200: any } } },
    async (request) => protectedResource(request, "/mcp"),
  );
  r.get(
    `${OAUTH_PATHS.prMetadata}/api`,
    { schema: { ...hidden, response: { 200: any } } },
    async (request) => protectedResource(request, "/api"),
  );

  // ---- Dynamic client registration (RFC 7591) ------------------------------

  const registration = z.object({
    client_name: z.string().trim().min(1).max(100).optional(),
    redirect_uris: z
      .array(z.string())
      .min(1)
      .max(MAX_REDIRECT_URIS)
      .refine((uris) => uris.every(isAllowedRedirectUri)),
    token_endpoint_auth_method: z.literal("none").optional(),
    grant_types: z
      .array(z.enum(["authorization_code", "refresh_token"]))
      .optional(),
    response_types: z.array(z.literal("code")).optional(),
    scope: z.string().max(1000).optional(),
  });

  r.post(
    OAUTH_PATHS.register,
    {
      schema: {
        ...hidden,
        body: any,
        response: { 201: any, 400: any, 429: any },
      },
    },
    async (request, reply) => {
      noStore(reply);
      const hit = registerLimit.hit(request.ip);
      if (!hit.allowed) {
        void reply.header("retry-after", String(hit.retryAfterSeconds));
        return reply.code(429).send({ error: "slow_down" });
      }
      const parsed = registration.safeParse(request.body);
      if (!parsed.success) {
        const uris = (request.body as { redirect_uris?: unknown } | null)
          ?.redirect_uris;
        return reply.code(400).send({
          error: Array.isArray(uris)
            ? "invalid_redirect_uri"
            : "invalid_client_metadata",
          error_description:
            "redirect_uris must be 1 to 10 https URLs, or http on localhost, 127.0.0.1 or [::1], without fragment; only public clients (token_endpoint_auth_method none) are supported.",
        });
      }
      const client = store.registerClient({
        clientName: parsed.data.client_name ?? "Application MCP",
        redirectUris: [...new Set(parsed.data.redirect_uris)],
      });
      if (!client) {
        return reply.code(400).send({
          error: "invalid_client_metadata",
          error_description: "Too many registered clients.",
        });
      }
      return reply.code(201).send({
        client_id: client.clientId,
        client_id_issued_at: Math.floor(now() / 1000),
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      });
    },
  );

  // ---- Authorization request ----------------------------------------------

  function parseAuthRequest(
    q: Record<string, unknown>,
    origin: string,
  ): Parsed {
    const str = (key: string): string | undefined =>
      typeof q[key] === "string" ? (q[key] as string) : undefined;
    const clientId = str("client_id");
    const client = clientId ? store.getClient(clientId) : undefined;
    if (!client) return { kind: "page", message: "Application inconnue." };
    const redirectUri = str("redirect_uri");
    // Exact match only; until it matches, errors are never sent to a URL.
    if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
      return {
        kind: "page",
        message: "L'adresse de retour ne correspond pas à celle enregistrée.",
      };
    }
    const state = str("state");
    const fail = (error: string, description: string): Parsed => ({
      kind: "redirect",
      redirectUri,
      state,
      error,
      description,
    });
    if (state !== undefined && state.length > MAX_STATE) {
      return fail("invalid_request", "state is too long");
    }
    if (str("response_type") !== "code") {
      return fail("unsupported_response_type", "response_type must be code");
    }
    const challenge = str("code_challenge");
    if (
      str("code_challenge_method") !== "S256" ||
      !challenge ||
      !PKCE_CHALLENGE.test(challenge)
    ) {
      return fail(
        "invalid_request",
        "PKCE with code_challenge_method S256 is required",
      );
    }
    const { scopes, unknown } = parseScopes(str("scope"));
    if (unknown.length > 0) {
      return fail("invalid_scope", `unknown scope: ${unknown.join(" ")}`);
    }
    const rawResource = str("resource");
    const resource =
      rawResource === undefined
        ? defaultResource(origin)
        : ownResource(rawResource, origin);
    if (resource === undefined) {
      return fail("invalid_target", "unknown resource");
    }
    return {
      kind: "ok",
      req: {
        clientId: client.clientId,
        clientName: client.clientName,
        redirectUri,
        state,
        codeChallenge: challenge,
        scopes: scopes.length > 0 ? scopes : READ_SCOPES,
        resource,
      },
    };
  }

  const callback = (
    redirectUri: string,
    params: Record<string, string | undefined>,
    origin: string,
  ): string => {
    const url = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) url.searchParams.set(k, v);
    }
    url.searchParams.set("iss", origin);
    return url.toString();
  };

  const sendHop = (
    reply: FastifyReply,
    nonce: string,
    url: string,
    label: string,
  ) =>
    noStore(reply)
      .header("referrer-policy", "no-referrer")
      .type("text/html; charset=utf-8")
      .send(hopPage(nonce, url, label));

  const sendError = (
    reply: FastifyReply,
    nonce: string,
    message: string,
    status = 400,
  ) =>
    noStore(reply)
      .code(status)
      .type("text/html; charset=utf-8")
      .send(errorPage(nonce, message));

  const redirectFailure = (
    parsed: Extract<Parsed, { kind: "redirect" }>,
    origin: string,
  ) =>
    callback(
      parsed.redirectUri,
      {
        error: parsed.error,
        error_description: parsed.description,
        state: parsed.state,
      },
      origin,
    );

  // The session cookie is SameSite=Strict, so it is not sent on the top-level
  // navigation that comes from the client. /authorize therefore validates the
  // request and hops (same-site, from this page) to /oauth/consent, which does
  // carry the cookie.
  r.get(
    OAUTH_PATHS.authorize,
    {
      schema: {
        ...hidden,
        querystring: any,
        response: { 200: any, 302: any, 400: any },
      },
    },
    async (request, reply) => {
      const origin = publicOrigin(config, request);
      const parsed = parseAuthRequest(
        request.query as Record<string, unknown>,
        origin,
      );
      if (parsed.kind === "page")
        return sendError(reply, request.cspNonce, parsed.message);
      if (parsed.kind === "redirect") {
        return noStore(reply).redirect(redirectFailure(parsed, origin), 302);
      }
      const query = request.url.split("?")[1] ?? "";
      return sendHop(
        reply,
        request.cspNonce,
        `${OAUTH_PATHS.consent}?${query}`,
        "Ouverture de la page d'autorisation…",
      );
    },
  );

  function sessionUser(request: FastifyRequest): User | undefined {
    const session = app.sessions.touch(
      readCookie(request.headers.cookie, SESSION_COOKIE),
    );
    const user = session && findUserByEmail(db, session.email);
    return user && !user.disabled ? user : undefined;
  }

  r.get(
    OAUTH_PATHS.consent,
    {
      schema: {
        ...hidden,
        querystring: any,
        response: { 200: any, 302: any, 400: any },
      },
    },
    async (request, reply) => {
      const origin = publicOrigin(config, request);
      const query = request.query as Record<string, unknown>;
      const parsed = parseAuthRequest(query, origin);
      if (parsed.kind === "page")
        return sendError(reply, request.cspNonce, parsed.message);
      if (parsed.kind === "redirect") {
        return noStore(reply).redirect(redirectFailure(parsed, origin), 302);
      }
      const user = sessionUser(request);
      if (!user) {
        // The front's login page sends the user back here once signed in.
        return noStore(reply).redirect(
          `/login?next=${encodeURIComponent(request.url)}`,
          302,
        );
      }
      const { req } = parsed;
      const offered = offeredScopes(user);
      const scopes = req.scopes.filter((s) => offered.includes(s));
      if (scopes.length === 0) {
        return sendError(
          reply,
          request.cspNonce,
          "Cette application ne demande aucun droit que votre compte puisse accorder.",
          403,
        );
      }
      const fields: Record<string, string> = {
        client_id: req.clientId,
        redirect_uri: req.redirectUri,
        response_type: "code",
        code_challenge: req.codeChallenge,
        code_challenge_method: "S256",
        scope: req.scopes.join(" "),
        ...(req.state === undefined ? {} : { state: req.state }),
        ...(req.resource === null ? {} : { resource: req.resource }),
      };
      return noStore(reply)
        .header("referrer-policy", "no-referrer")
        .type("text/html; charset=utf-8")
        .send(
          consentPage(request.cspNonce, {
            clientName: req.clientName,
            redirectHost: new URL(req.redirectUri).host,
            email: user.email,
            fields,
            scopes: scopes.map((scope) => ({
              scope,
              label: SCOPE_LABELS[scope],
            })),
          }),
        );
    },
  );

  r.post(
    OAUTH_PATHS.consent,
    {
      bodyLimit: 16 * 1024,
      schema: {
        ...hidden,
        body: any,
        response: { 200: any, 400: any, 401: any, 403: any },
      },
    },
    async (request, reply) => {
      const origin = publicOrigin(config, request);
      if (!isSameSiteMutation(request)) {
        return sendError(reply, request.cspNonce, "Requête refusée.", 403);
      }
      const user = sessionUser(request);
      if (!user) {
        return sendError(
          reply,
          request.cspNonce,
          "Votre session a expiré. Recommencez depuis l'application.",
          401,
        );
      }
      const body = (request.body ?? {}) as Record<string, unknown>;
      const parsed = parseAuthRequest(body, origin);
      if (parsed.kind === "page")
        return sendError(reply, request.cspNonce, parsed.message);
      if (parsed.kind === "redirect") {
        return sendHop(
          reply,
          request.cspNonce,
          redirectFailure(parsed, origin),
          "Retour vers l'application…",
        );
      }
      const { req } = parsed;
      const wanted = ([] as unknown[]).concat(body["grant"] ?? []);
      const offered = offeredScopes(user);
      // What is granted can only be requested AND ticked AND within this user's rights.
      const granted = req.scopes.filter(
        (s) => wanted.includes(s) && offered.includes(s),
      );
      if (body["decision"] !== "allow" || granted.length === 0) {
        return sendHop(
          reply,
          request.cspNonce,
          callback(
            req.redirectUri,
            { error: "access_denied", state: req.state },
            origin,
          ),
          "Accès refusé. Retour vers l'application…",
        );
      }
      const userRow = db
        .prepare("select id from users where email = ?")
        .get(user.email) as { id: number };
      const code = store.createGrantWithCode({
        userId: userRow.id,
        clientId: req.clientId,
        scopes: granted,
        resource: req.resource,
        codeChallenge: req.codeChallenge,
        redirectUri: req.redirectUri,
        actor: `session:${user.email}`,
      });
      return sendHop(
        reply,
        request.cspNonce,
        callback(req.redirectUri, { code, state: req.state }, origin),
        "Accès autorisé. Retour vers l'application…",
      );
    },
  );

  // ---- Token and revocation ------------------------------------------------

  const oauthError = (
    reply: FastifyReply,
    error: string,
    description: string,
    status = 400,
  ) =>
    noStore(reply).code(status).send({ error, error_description: description });

  const tokenBody = z.object({
    grant_type: z.string(),
    client_id: z.string().min(1).max(100),
    code: z.string().max(256).optional(),
    redirect_uri: z.string().max(2048).optional(),
    code_verifier: z.string().regex(PKCE_VERIFIER).optional(),
    refresh_token: z.string().max(256).optional(),
    scope: z.string().max(1000).optional(),
    resource: z.string().max(2048).optional(),
  });

  r.post(
    OAUTH_PATHS.token,
    {
      bodyLimit: 16 * 1024,
      schema: {
        ...hidden,
        body: any,
        response: { 200: any, 400: any, 429: any },
      },
    },
    async (request, reply) => {
      const hit = tokenLimit.hit(request.ip);
      if (!hit.allowed) {
        void reply.header("retry-after", String(hit.retryAfterSeconds));
        return noStore(reply).code(429).send({ error: "slow_down" });
      }
      const parsed = tokenBody.safeParse(request.body);
      if (!parsed.success) {
        return oauthError(
          reply,
          "invalid_request",
          "Missing or malformed parameter.",
        );
      }
      const b = parsed.data;
      if (!store.getClient(b.client_id)) {
        return oauthError(reply, "invalid_client", "Unknown client.");
      }
      const origin = publicOrigin(config, request);
      const resource =
        b.resource === undefined ? undefined : ownResource(b.resource, origin);
      if (b.resource !== undefined && resource === undefined) {
        return oauthError(reply, "invalid_target", "Unknown resource.");
      }
      let result;
      if (b.grant_type === "authorization_code") {
        if (!b.code || !b.redirect_uri || !b.code_verifier) {
          return oauthError(
            reply,
            "invalid_request",
            "code, redirect_uri and code_verifier are required.",
          );
        }
        // A code is bound to the resource of its authorization request.
        const bound = store.codeResource(b.code);
        if (resource !== undefined && bound !== null && resource !== bound) {
          return oauthError(reply, "invalid_target", "Resource mismatch.");
        }
        result = store.exchangeCode({
          code: b.code,
          clientId: b.client_id,
          redirectUri: b.redirect_uri,
          codeVerifier: b.code_verifier,
        });
      } else if (b.grant_type === "refresh_token") {
        if (!b.refresh_token) {
          return oauthError(
            reply,
            "invalid_request",
            "refresh_token is required.",
          );
        }
        const { scopes, unknown } = parseScopes(b.scope);
        if (unknown.length > 0) {
          return oauthError(reply, "invalid_scope", "Unknown scope.");
        }
        result = store.refresh({
          token: b.refresh_token,
          clientId: b.client_id,
          scopes,
          resource,
          origin,
        });
      } else {
        return oauthError(
          reply,
          "unsupported_grant_type",
          "Use authorization_code or refresh_token.",
        );
      }
      if (typeof result === "string") {
        return oauthError(
          reply,
          result,
          result === "invalid_grant"
            ? "The code or refresh token is invalid, expired or already used."
            : result === "invalid_target"
              ? "The requested resource is wider than the token's."
              : "The requested scope was not granted.",
        );
      }
      return noStore(reply).send({
        access_token: result.accessToken,
        token_type: "Bearer",
        expires_in: result.expiresIn,
        refresh_token: result.refreshToken,
        scope: result.scope,
      });
    },
  );

  const revokeBody = z.object({
    token: z.string().min(1).max(256),
    token_type_hint: z.string().optional(),
    client_id: z.string().min(1).max(100),
  });

  r.post(
    OAUTH_PATHS.revoke,
    {
      bodyLimit: 16 * 1024,
      schema: { ...hidden, body: any, response: { 200: any, 400: any } },
    },
    async (request, reply) => {
      const parsed = revokeBody.safeParse(request.body);
      if (!parsed.success) {
        return oauthError(
          reply,
          "invalid_request",
          "token and client_id are required.",
        );
      }
      // RFC 7009: the answer does not reveal whether the token existed.
      store.revokeByToken(parsed.data.token, parsed.data.client_id);
      return noStore(reply).send({});
    },
  );
}
