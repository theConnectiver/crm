import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyRequest {
    /** Per-request CSP nonce; any HTML this server renders must tag its scripts with it. */
    cspNonce: string;
  }
}

export const contentSecurityPolicy = (nonce: string) =>
  [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

/** Set on onRequest so errors, 404s, redirects and rate-limit answers carry them too. */
export function registerSecurityHeaders(app: FastifyInstance): void {
  app.decorateRequest("cspNonce", "");
  app.addHook("onRequest", async (request, reply) => {
    request.cspNonce = randomBytes(16).toString("base64");
    void reply
      .header(
        "strict-transport-security",
        "max-age=31536000; includeSubDomains; preload",
      )
      .header("x-content-type-options", "nosniff")
      .header("x-frame-options", "DENY")
      .header("referrer-policy", "strict-origin-when-cross-origin")
      .header("permissions-policy", "camera=(), microphone=(), geolocation=()")
      .header("cross-origin-opener-policy", "same-origin")
      .header("cross-origin-resource-policy", "same-origin")
      .header(
        "content-security-policy",
        contentSecurityPolicy(request.cspNonce),
      )
      // Responses carry personal data: nothing may be cached.
      .header("cache-control", "no-store");
  });
}
