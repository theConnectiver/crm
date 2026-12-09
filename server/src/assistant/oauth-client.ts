// OAuth 2.1 public client for the assistant loop: dynamic client registration,
// PKCE (S256), authorization code, refresh rotation. The loop holds no
// credential of its own: the owner's consent (a person, signed in) is the only
// way a token is issued, and the grant is bound to that user by the server.
import { createHash, randomBytes } from "node:crypto";
import { ASSISTANT_SCOPES } from "../settings/assistant.ts";
import type { Http } from "./http.ts";

/** Used as redirect target; nothing listens there, the consent step hands the callback URL back. */
export const ASSISTANT_REDIRECT = "http://127.0.0.1/assistant/callback";
const FORM = { "content-type": "application/x-www-form-urlencoded" };

/**
 * The owner's decision. Receives the authorization URL, returns the callback
 * URL the server redirected to (carrying `code` and `state`, or `error`).
 * Supplied by the caller: in production it is the owner's tap on the consent
 * page, never something the loop can do for itself.
 */
export type ConsentProvider = (authorizeUrl: string) => Promise<string>;

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  scopes: string[];
  /** Epoch ms after which the access token must be refreshed. */
  expiresAt: number;
}

const form = (data: Record<string, string>) =>
  new URLSearchParams(data).toString();

/** The assistant may only ask for scopes of the AI-1 list; mail is never in it. */
export function assertAssistantScopes(scopes: readonly string[]): string[] {
  const allowed = new Set<string>(ASSISTANT_SCOPES);
  const bad = scopes.filter((s) => !allowed.has(s));
  if (bad.length > 0 || scopes.length === 0) {
    throw new Error(
      `assistant scopes refused: ${bad.join(", ") || "none requested"}`,
    );
  }
  return [...new Set(scopes)];
}

const parseTokens = (body: string, now: number): Tokens => {
  const j = JSON.parse(body) as {
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    expires_in?: number;
  };
  if (!j.access_token || !j.refresh_token) {
    throw new Error("token endpoint answered without tokens");
  }
  return {
    accessToken: j.access_token,
    refreshToken: j.refresh_token,
    scopes: (j.scope ?? "").split(" ").filter(Boolean),
    expiresAt: now + (j.expires_in ?? 900) * 1000,
  };
};

export interface OAuthClient {
  clientId: string;
  tokens: Tokens;
  /** Rotates the refresh token; a refused refresh throws. */
  refresh(): Promise<Tokens>;
  /** RFC 7009. */
  revoke(): Promise<void>;
}

export async function connectOAuth(opts: {
  http: Http;
  /** Public origin of the CRM; `<origin>/mcp` is the resource asked for (RFC 8707). */
  origin: string;
  scopes: readonly string[];
  consent: ConsentProvider;
  clientName?: string;
  /** Called with the client id right after registration, before consent. */
  onRegistered?: (clientId: string) => void;
  now?: () => number;
}): Promise<OAuthClient> {
  const { http, origin, consent, now = Date.now } = opts;
  const scopes = assertAssistantScopes(opts.scopes);
  const resource = `${origin.replace(/\/$/, "")}/mcp`;

  const reg = await http({
    method: "POST",
    path: "/oauth/register",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: opts.clientName ?? "Assistant",
      redirect_uris: [ASSISTANT_REDIRECT],
      token_endpoint_auth_method: "none",
    }),
  });
  if (reg.status !== 201) {
    throw new Error(`client registration failed (${reg.status})`);
  }
  const clientId = (JSON.parse(reg.body) as { client_id: string }).client_id;

  opts.onRegistered?.(clientId);

  const verifier = randomBytes(32).toString("base64url");
  const state = randomBytes(16).toString("base64url");
  const authorizeUrl = `/oauth/authorize?${form({
    client_id: clientId,
    redirect_uri: ASSISTANT_REDIRECT,
    response_type: "code",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    scope: scopes.join(" "),
    state,
    resource,
  })}`;

  const callback = new URL(await consent(authorizeUrl));
  if (callback.searchParams.get("state") !== state) {
    throw new Error("consent callback state mismatch");
  }
  const code = callback.searchParams.get("code");
  if (!code) {
    throw new Error(
      `consent refused: ${callback.searchParams.get("error") ?? "no code"}`,
    );
  }

  const post = async (data: Record<string, string>): Promise<Tokens> => {
    const res = await http({
      method: "POST",
      path: "/oauth/token",
      headers: FORM,
      body: form({ client_id: clientId, ...data }),
    });
    if (res.status !== 200)
      throw new Error(`token request failed (${res.status})`);
    return parseTokens(res.body, now());
  };

  const client: OAuthClient = {
    clientId,
    tokens: await post({
      grant_type: "authorization_code",
      code,
      redirect_uri: ASSISTANT_REDIRECT,
      code_verifier: verifier,
      resource,
    }),
    async refresh() {
      client.tokens = await post({
        grant_type: "refresh_token",
        refresh_token: client.tokens.refreshToken,
        resource,
      });
      return client.tokens;
    },
    async revoke() {
      await http({
        method: "POST",
        path: "/oauth/revoke",
        headers: FORM,
        body: form({ client_id: clientId, token: client.tokens.refreshToken }),
      });
    },
  };
  return client;
}

/** Helper for consent providers: the redirect target of the server's hop page. */
export function callbackFromHop(html: string): string {
  const m = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(html);
  if (!m) throw new Error("no redirect in the consent answer");
  return m[1]!.replaceAll("&amp;", "&");
}
