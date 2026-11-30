import type { FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { z } from "zod";

/** An error whose status and message are safe to show to the client. */
export class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
  }
}

/** API and auth paths are never shell routes: they always get a JSON answer. */
export function isServerPath(url: string): boolean {
  const path = url.split("?")[0] ?? "";
  return path.startsWith("/api/") || path.startsWith("/auth/");
}

export const errorBodySchema = z.object({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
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

/** Every error leaves as `{ statusCode, error, message }`; 5xx details stay in the log. */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    let status = 500;
    let message = "Internal Server Error";
    if (error instanceof HttpError) {
      status = error.statusCode;
      message = error.message;
    } else if (hasZodFastifySchemaValidationErrors(error)) {
      status = 400;
      message = error.validation
        .map((issue) => `${issue.instancePath || "/"}: ${issue.message}`)
        .join("; ");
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
    void reply.status(status).send({
      statusCode: status,
      error: REASONS[status] ?? "Error",
      message,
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
