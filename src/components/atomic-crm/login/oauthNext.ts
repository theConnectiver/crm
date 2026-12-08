/**
 * Where to go after signing in when an OAuth client sent the user here: the
 * server's consent page, as a same-origin path. Anything else is ignored, so
 * `?next=` can never be an open redirect.
 */
export function oauthNextPath(search: string): string | null {
  const next = new URLSearchParams(search).get("next");
  if (next === null || !next.startsWith("/oauth/consent?")) return null;
  return /[\\\s]/.test(next) ? null : next;
}
