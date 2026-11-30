import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";

declare module "fastify" {
  interface FastifyRequest {
    /** Per-request CSP nonce; any HTML this server renders must tag its scripts with it. */
    cspNonce: string;
  }
}

/** Placeholder in the built index.html, replaced by the nonce on every response. */
export const NONCE_MARKER = "__CSP_NONCE__";

/** CSP of an HTML document: scripts and styles run only with this response's nonce. */
export const htmlContentSecurityPolicy = (nonce: string) =>
  [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "connect-src 'self'",
    "font-src 'self'",
    // Only this app's own documents may be framed (the mail body renderer, which
    // carries its own CSP); no script or style rule of the app is relaxed for it.
    "frame-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

/** CSP of everything else (JSON, errors, assets): nothing may load or embed it. */
export const dataContentSecurityPolicy =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/**
 * The fixed headers go on at onRequest, so errors, 404s, redirects and
 * rate-limit answers carry them too. The CSP and the cache policy depend on
 * what is sent, so they are set at onSend.
 */
export function registerSecurityHeaders(app: FastifyInstance): void {
  app.decorateRequest("cspNonce", "");
  app.addHook("onRequest", async (request, reply) => {
    request.cspNonce = randomBytes(16).toString("base64");
    void reply
      .header("strict-transport-security", "max-age=31536000")
      .header("x-content-type-options", "nosniff")
      .header("x-frame-options", "DENY")
      .header("referrer-policy", "strict-origin-when-cross-origin")
      .header("permissions-policy", "camera=(), microphone=(), geolocation=()")
      .header("cross-origin-opener-policy", "same-origin")
      .header("cross-origin-resource-policy", "same-origin");
  });
  app.addHook("onSend", async (request, reply, payload) => {
    const type = String(reply.getHeader("content-type") ?? "");
    // A route that serves a document with its own strict policy (the mail
    // body renderer) sets it itself; every other answer gets one of the two below.
    if (reply.getHeader("content-security-policy") === undefined) {
      void reply.header(
        "content-security-policy",
        type.startsWith("text/html")
          ? htmlContentSecurityPolicy(request.cspNonce)
          : dataContentSecurityPolicy,
      );
    }
    // Responses carry personal data: nothing is cached unless a route said so.
    if (reply.getHeader("cache-control") === undefined) {
      void reply.header("cache-control", "no-store");
    }
    return payload;
  });
}
