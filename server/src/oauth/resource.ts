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

/** The resource a client gets when it sends none. */
export const defaultResource = (origin: string) => `${origin}/mcp`;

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
