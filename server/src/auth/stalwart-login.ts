// Credential check against Stalwart (ADR-010 point 7, spike V1 section A):
// POST /api/auth on the INTERNAL URL, the endpoint Stalwart's own sign-in page
// uses. It is not a documented API: the answers are covered by a fixture test
// and a startup canary. The redirect is never followed and the OAuth code is
// never redeemed. The password and the code are only put in the request body;
// they are not stored, logged, or kept in an error.

import { createHash, randomBytes } from "node:crypto";
import { createEgressFetch, EgressBlockedError } from "../net/egress.ts";
import { internalUrlProblem } from "../stalwart/admin/internal-host.ts";

export type LoginAnswer = "success" | "mfaRequired" | "failure";

/** Stalwart did not give a usable answer (down, banned, 5xx, wrong shape). */
export class StalwartLoginUnavailableError extends Error {
  /**
   * True when the request may have reached Stalwart (timeout, bad status,
   * unreadable body, connection cut): Stalwart may have counted a failure.
   * False only when nothing was sent (connection refused, DNS, egress block).
   */
  readonly sent: boolean;
  constructor(reason: string, sent = true) {
    super(`Stalwart login check unavailable: ${reason}`);
    this.name = "StalwartLoginUnavailableError";
    this.sent = sent;
  }
}

const NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);

/** The fetch failed before any byte of the request left. */
function failedBeforeSend(error: unknown): boolean {
  if (error instanceof EgressBlockedError) return true;
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === "string" && NOT_SENT_CODES.has(cause.code);
}

export type StalwartLoginSettings = {
  internalUrl: string;
  allowedPublicHosts: readonly string[];
  /** OAuth client registered at Stalwart for the CRM. */
  clientId: string;
  /** Registered redirect URI; never followed. */
  redirectUri: string;
};

const SUCCESS_TYPES = new Set(["authenticated", "redirect", "consentRequired"]);
const b64url = (buffer: Buffer) => buffer.toString("base64url");

export type StalwartLoginClient = ReturnType<typeof createStalwartLoginClient>;

export function createStalwartLoginClient(options: {
  settings: StalwartLoginSettings;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}) {
  const { internalUrl, allowedPublicHosts, clientId, redirectUri } =
    options.settings;
  const problem = internalUrlProblem(internalUrl, allowedPublicHosts);
  if (problem) throw new Error(`STALWART_INTERNAL_URL ${problem}`);
  const doFetch = createEgressFetch({
    allowedHosts: [new URL(internalUrl).hostname],
    fetchImpl: options.fetchImpl,
  });
  const timeoutMs = options.timeoutMs ?? 10_000;

  /** The authorization query a registered client sends: PKCE, state, nonce. */
  function authorizationQuery(): string {
    const verifier = b64url(randomBytes(32));
    return new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "openid",
      state: b64url(randomBytes(16)),
      nonce: b64url(randomBytes(16)),
      code_challenge: b64url(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256",
    }).toString();
  }

  return {
    /**
     * One call, no retry (a retry would burn the failure budget).
     * Success types: authenticated, redirect, consentRequired. Any other type
     * is a failure, whatever it says.
     */
    async check(input: {
      email: string;
      password: string;
      mfaToken?: string;
    }): Promise<LoginAnswer> {
      let response: Response;
      try {
        response = await doFetch(`${internalUrl}/api/auth`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "authCode",
            accountName: input.email,
            accountSecret: input.password,
            query: authorizationQuery(),
            ...(input.mfaToken ? { mfaToken: input.mfaToken } : {}),
          }),
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        // Deliberately no error text: it could echo the request.
        throw new StalwartLoginUnavailableError(
          "request failed",
          !failedBeforeSend(error),
        );
      }
      if (response.status !== 200) {
        throw new StalwartLoginUnavailableError(`status ${response.status}`);
      }
      let type: unknown;
      try {
        type = ((await response.json()) as { type?: unknown } | null)?.type;
      } catch {
        throw new StalwartLoginUnavailableError("answer is not JSON");
      }
      if (typeof type !== "string") {
        throw new StalwartLoginUnavailableError("answer has no type");
      }
      if (SUCCESS_TYPES.has(type)) return "success";
      return type === "mfaRequired" ? "mfaRequired" : "failure";
    },
  };
}
