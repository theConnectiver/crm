import { randomBytes } from "node:crypto";

/**
 * OAuth resource indicators (RFC 8707). The server's own resources are its
 * origin, `/mcp` and `/api`; a token is bound to exactly one of them.
 */

/** Canonical form: absolute http(s) URI, no fragment, no trailing slash. Undefined when malformed. */
export function normalizeResource(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  if (url.hash !== "" || value.includes("#")) return undefined;
  if (url.username !== "" || url.password !== "" || url.search !== "") {
    return undefined;
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** The resource a client gets when it sends none: the whole server (API and /mcp). */
export const defaultResource = (origin: string) => origin;

/** This server's resources. */
export const ownResources = (origin: string): string[] => [
  origin,
  `${origin}/mcp`,
  `${origin}/api`,
];

/** The normalized requested resource if it is ours, else undefined (invalid_target). */
export function ownResource(value: string, origin: string): string | undefined {
  const normalized = normalizeResource(value);
  return normalized !== undefined &&
    ownResources(normalizeResource(origin) ?? origin).includes(normalized)
    ? normalized
    : undefined;
}

/** Does a token bound to `audience` (null: legacy grant, default) serve this server? */
export const audienceIsOurs = (
  audience: string | null,
  origin: string,
): boolean => audience === null || ownResource(audience, origin) !== undefined;

/** A refresh may keep or narrow the audience, never widen it. */
export const narrows = (
  wanted: string,
  current: string | null,
  origin: string,
): boolean => {
  const base = normalizeResource(origin) ?? origin;
  return current === null
    ? ownResources(base).includes(wanted)
    : wanted === current || current === base;
};

/** The surface a Bearer request reaches: the REST API directly, or /mcp (and the routes it calls). */
export type Surface = "api" | "mcp";

/**
 * Does a token bound to `audience` serve this surface? The origin and a legacy
 * grant (null) serve both; `/api` serves only direct API calls, `/mcp` only the
 * MCP endpoint and the routes it calls on the caller's behalf.
 */
export function audienceServes(
  audience: string | null,
  origin: string,
  surface: Surface,
): boolean {
  if (audience === null) return true;
  const own = ownResource(audience, origin);
  if (own === undefined) return false;
  const base = normalizeResource(origin) ?? origin;
  return own === base || own === `${base}/${surface}`;
}

/** Secret of this process that marks an in-process call made by the MCP bridge. */
export const MCP_BRIDGE_HEADER = "x-sluice-mcp-bridge";
export const MCP_BRIDGE_SECRET = randomBytes(24).toString("hex");
