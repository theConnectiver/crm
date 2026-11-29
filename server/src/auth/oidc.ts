import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from "jose";
import { z } from "zod";
import type { Config } from "../config.ts";

/** The identity provider cannot be reached or answered garbage: map to 503. */
export class ProviderUnavailableError extends Error {}
/** The login attempt is invalid (bad code, token or claims): map to 4xx. */
export class LoginRejectedError extends Error {
  readonly status: number;
  /**
   * Set when a genuine, signed ID token names an identity that is refused:
   * the operator reads `subject` in the log to configure OIDC_ADMIN_SUB.
   */
  readonly refused?: { subject: string; reason: RefusalReason };
  constructor(
    message: string,
    status = 401,
    refused?: { subject: string; reason: RefusalReason },
  ) {
    super(message);
    this.status = status;
    this.refused = refused;
  }
}

/** Why an authenticated identity was refused. Logged, never the email. */
export type RefusalReason =
  | "no-admin-sub-configured"
  | "sub-mismatch"
  | "email-mismatch"
  | "email-unverified"
  | "account-id-mismatch";

export type OidcConfig = Config["oidc"];
export type Identity = { subject: string; email: string };
type AdminClaims = {
  sub: string;
  email?: unknown;
  emailVerified?: unknown;
  accountId?: unknown;
};

const REQUEST_TIMEOUT_MS = 5000;
const ALLOWED_ALGS = ["RS256", "RS384", "RS512", "PS256", "ES256", "EdDSA"];

const metadataSchema = z.object({
  issuer: z.string(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  jwks_uri: z.url(),
});
type Metadata = z.infer<typeof metadataSchema>;

const tokenResponseSchema = z.object({ id_token: z.string().min(1) });

const sha256Base64Url = (value: string) =>
  createHash("sha256").update(value).digest("base64url");

export const randomToken = () => randomBytes(32).toString("base64url");

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export type OidcClient = ReturnType<typeof createOidcClient>;

/**
 * Minimal OIDC relying party. Every network call goes through `fetchImpl`
 * (the egress guard), so only the configured Stalwart host is contacted.
 */
export function createOidcClient(config: OidcConfig, fetchImpl: typeof fetch) {
  async function getJson(url: string, init?: RequestInit): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new ProviderUnavailableError("identity provider unreachable");
    }
    if (response.status >= 500) {
      throw new ProviderUnavailableError("identity provider error");
    }
    if (!response.ok) {
      // 4xx from the token endpoint means this login attempt was refused.
      throw new LoginRejectedError("identity provider refused the request");
    }
    try {
      return await response.json();
    } catch {
      throw new ProviderUnavailableError("identity provider sent bad JSON");
    }
  }

  async function discover(): Promise<Metadata> {
    let raw: unknown;
    try {
      raw = await getJson(`${config.issuer}/.well-known/openid-configuration`);
    } catch (error) {
      if (error instanceof LoginRejectedError) {
        throw new ProviderUnavailableError("discovery document unavailable");
      }
      throw error;
    }
    const parsed = metadataSchema.safeParse(raw);
    if (!parsed.success || parsed.data.issuer !== config.issuer) {
      throw new ProviderUnavailableError("discovery document invalid");
    }
    return parsed.data;
  }

  return {
    /** Start a login: returns the redirect URL and the secrets to remember. */
    async begin() {
      if (!config.redirectUri) {
        throw new ProviderUnavailableError("login is not configured");
      }
      const meta = await discover();
      const state = randomToken();
      const nonce = randomToken();
      const codeVerifier = randomToken();
      const url = new URL(meta.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: config.clientId,
        redirect_uri: config.redirectUri,
        scope: config.scope,
        state,
        nonce,
        code_challenge: sha256Base64Url(codeVerifier),
        code_challenge_method: "S256",
      }).toString();
      return { url: url.toString(), state, nonce, codeVerifier };
    },

    /** Exchange the code, validate the ID token, require the admin identity (403 otherwise). */
    async complete(input: {
      code: string;
      codeVerifier: string;
      nonce: string;
    }): Promise<Identity> {
      if (!config.redirectUri) {
        throw new ProviderUnavailableError("login is not configured");
      }
      const meta = await discover();
      const headers = new Headers({
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      });
      if (config.clientSecret) {
        const pair = `${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`;
        headers.set(
          "authorization",
          `Basic ${Buffer.from(pair).toString("base64")}`,
        );
      }
      const tokens = tokenResponseSchema.safeParse(
        await getJson(meta.token_endpoint, {
          method: "POST",
          headers,
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: input.code,
            redirect_uri: config.redirectUri,
            client_id: config.clientId,
            code_verifier: input.codeVerifier,
          }),
        }),
      );
      if (!tokens.success) {
        throw new ProviderUnavailableError("token response invalid");
      }

      const jwks = (await getJson(meta.jwks_uri)) as JSONWebKeySet;
      let payload;
      try {
        ({ payload } = await jwtVerify(
          tokens.data.id_token,
          createLocalJWKSet(jwks),
          {
            issuer: config.issuer,
            audience: config.clientId,
            algorithms: ALLOWED_ALGS,
            requiredClaims: ["exp", "iat", "sub"],
            clockTolerance: 30,
          },
        ));
      } catch {
        throw new LoginRejectedError("identity token rejected");
      }
      if (
        typeof payload.nonce !== "string" ||
        !safeEqual(payload.nonce, input.nonce)
      ) {
        throw new LoginRejectedError("identity token rejected");
      }
      if (
        Array.isArray(payload.aud) &&
        payload.aud.length > 1 &&
        payload.azp !== config.clientId
      ) {
        throw new LoginRejectedError("identity token rejected");
      }
      const subject = String(payload.sub);
      const claims: AdminClaims = {
        sub: subject,
        email: payload.email,
        emailVerified: payload.email_verified,
        accountId: payload.accountId ?? payload.account_id,
      };
      const reason = admitReason(claims, config);
      if (reason) {
        throw new LoginRejectedError("this account may not use the CRM", 403, {
          subject,
          reason,
        });
      }
      // Without an email claim the admin is identified by `sub` alone; the
      // configured admin email is then the one shown for the session.
      return {
        subject,
        email:
          typeof claims.email === "string"
            ? claims.email.toLowerCase()
            : config.adminEmail,
      };
    },
  };
}

/**
 * Only the owner may log in, fail closed. The `sub` must be exactly the
 * configured admin sub. When the provider sends an email claim it must be the
 * admin's (case-insensitive) and not flagged unverified; when it sends no email
 * claim, the exact sub alone decides. When the provider exposes an account id
 * it must be "g". Returns the refusal reason, or undefined to admit.
 */
function admitReason(
  claims: AdminClaims,
  config: OidcConfig,
): RefusalReason | undefined {
  if (config.adminSub === undefined) return "no-admin-sub-configured";
  if (!safeEqual(claims.sub, config.adminSub)) return "sub-mismatch";
  if (claims.email !== undefined) {
    if (
      typeof claims.email !== "string" ||
      claims.email.toLowerCase() !== config.adminEmail
    ) {
      return "email-mismatch";
    }
    if (claims.emailVerified === false) return "email-unverified";
  }
  if (claims.accountId !== undefined && claims.accountId !== "g") {
    return "account-id-mismatch";
  }
  return undefined;
}
