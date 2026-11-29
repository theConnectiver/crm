import type { FastifyRequest } from "fastify";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Cross-site request check for cookie-authenticated mutations. Browsers send
 * Sec-Fetch-Site on every request; older ones still send Origin on a POST.
 * With neither, the request is not from a browser page and cannot use a cookie.
 */
export function isSameSiteMutation(request: FastifyRequest): boolean {
  const site = request.headers["sec-fetch-site"];
  if (site !== undefined) return site === "same-origin";
  const origin = request.headers.origin;
  if (typeof origin !== "string") return false;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

export const isMutation = (request: FastifyRequest) =>
  !SAFE_METHODS.has(request.method);
