// Minimal HTTP seam of the assistant loop: the loop only ever talks to the
// CRM through HTTP (OAuth endpoints and /mcp), never through the database.
// See adr/ADR-022-assistant-loop-as-oauth-client.md
import type { FastifyInstance } from "fastify";

export interface HttpRequest {
  method: "GET" | "POST";
  /** Path and query, relative to the CRM origin (for example "/oauth/token"). */
  path: string;
  headers?: Record<string, string>;
  body?: string;
  /** Aborts the request (budget of the caller). */
  signal?: AbortSignal;
}

export interface HttpResponse {
  status: number;
  body: string;
}

export type Http = (request: HttpRequest) => Promise<HttpResponse>;

/** Real network: the CRM seen from outside (or from the same host) at `origin`. */
export function fetchHttp(origin: string, timeoutMs = 30_000): Http {
  return async (r) => {
    const res = await fetch(new URL(r.path, origin), {
      method: r.method,
      headers: r.headers,
      body: r.body,
      redirect: "manual",
      signal: r.signal
        ? AbortSignal.any([r.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, body: await res.text() };
  };
}

/** In-process: the same routes through Fastify's injector. Same code path, no socket. */
export function injectHttp(app: FastifyInstance): Http {
  return async (r) => {
    const sent = app.inject({
      method: r.method,
      url: r.path,
      headers: r.headers,
      payload: r.body,
    });
    const res = r.signal
      ? await Promise.race([
          sent,
          new Promise<never>((_, reject) => {
            const abort = () => reject(r.signal!.reason);
            if (r.signal!.aborted) abort();
            else r.signal!.addEventListener("abort", abort, { once: true });
          }),
        ])
      : await sent;
    return { status: res.statusCode, body: res.body };
  };
}
