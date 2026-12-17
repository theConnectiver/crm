import type { FastifyInstance, FastifyRequest } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { z } from "zod";
import { JmapMethodError } from "./stalwart/errors.ts";

/** An error whose status and message are safe to show to the client. */
export class HttpError extends Error {
  readonly statusCode: number;
  /** Stable machine-readable code, for clients that translate the message. */
  readonly code?: string;
  readonly count?: number;
  /** `extra` is either a bare code or `{ code, count }`. */
  constructor(
    statusCode: number,
    message: string,
    extra: string | { code?: string; count?: number } = {},
  ) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    const parsed = typeof extra === "string" ? { code: extra } : extra;
    this.code = parsed.code;
    this.count = parsed.count;
  }
}

/** Stalwart answered `accountNotFound`: the account id of the URL is unknown to it. */
export const isAccountNotFound = (error: unknown): boolean =>
  error instanceof JmapMethodError && error.type === "accountNotFound";

/** API and auth paths are never shell routes: they always get a JSON answer. */
export function isServerPath(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return path.startsWith("/api/") || path.startsWith("/auth/");
}

export const errorBodySchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  code: z.string().optional(),
  count: z.number().int().optional(),
});

const REASONS: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  413: "Payload Too Large",
  415: "Unsupported Media Type",
  422: "Unprocessable Entity",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

const isNavigation = (request: FastifyRequest): boolean =>
  !isServerPath(request.url) &&
  request.method === "GET" &&
  request.headers.accept?.includes("text/html") === true;

/**
 * What a browser shows when the rate limit stops a page load: a short French
 * page that reloads itself once the wait is over, never the raw JSON. The page
 * carries no script; the style uses this response's CSP nonce.
 */
function tooManyRequestsPage(nonce: string, retryAfterSeconds: number): string {
  const wait = Math.max(1, Math.floor(retryAfterSeconds));
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="${wait}">
<title>COSMO CRM : trop de requêtes</title>
<style nonce="${nonce}">
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;padding:16px;box-sizing:border-box}
main{max-width:28rem}
h1{font-size:1.25rem;margin:0 0 .5rem}
p{margin:0;line-height:1.5}
</style>
</head>
<body>
<main>
<h1>Trop de requêtes</h1>
<p>Trop de pages ont été demandées en peu de temps. COSMO CRM se recharge tout seul dans ${wait} s.</p>
</main>
</body>
</html>
`;
}

/** Every error leaves as `{ statusCode, error, message }`; 5xx details stay in the log. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    let status = 500;
    let message = "Internal Server Error";
    let extra: { code?: string; count?: number } = {};
    if (error instanceof HttpError) {
      status = error.statusCode;
      message = error.message;
      if (error.code !== undefined) {
        extra = { code: error.code, count: error.count };
      }
    } else if (isAccountNotFound(error)) {
      // The super-admin named a Stalwart account that does not exist.
      status = 404;
      message = "Account not found.";
    } else if (hasZodFastifySchemaValidationErrors(error)) {
      status = 400;
      message = error.validation
        .map((issue) => `${issue.instancePath || "/"}: ${issue.message}`)
        .join("; ");
      // Out-of-range quote line numbers carry a code the client translates.
      if (
        error.validation.some((i) =>
          /^\/lines\/\d+\/(quantity|unitPriceCents|discountPercent)$/.test(
            i.instancePath,
          ),
        )
      ) {
        extra = { code: "quote_line_invalid" };
      }
    } else if (
      typeof (error as { statusCode?: unknown }).statusCode === "number" &&
      (error as { statusCode: number }).statusCode < 500 &&
      (error as { statusCode: number }).statusCode >= 400
    ) {
      status = (error as { statusCode: number }).statusCode;
      message = (error as Error).message;
    } else {
      request.log.error({ err: error }, "unhandled error");
    }
    if (status === 429 && isNavigation(request)) {
      const retry = Number(reply.getHeader("retry-after")) || 60;
      return reply
        .status(429)
        .type("text/html; charset=utf-8")
        .header("cache-control", "no-store")
        .send(tooManyRequestsPage(request.cspNonce, retry));
    }
    void reply.status(status).send({
      statusCode: status,
      error: REASONS[status] ?? "Error",
      message,
      ...extra,
    });
  });

  app.setNotFoundHandler((request, reply) => {
    // Browser navigation to a client-side route: hand over the SPA shell.
    if (
      !isServerPath(request.url) &&
      app.hasDecorator("serveSpa") &&
      request.method === "GET" &&
      request.headers.accept?.includes("text/html")
    ) {
      return app.serveSpa(request, reply);
    }
    void reply.status(404).send({
      statusCode: 404,
      error: "Not Found",
      message: "Route not found",
    });
  });
}
