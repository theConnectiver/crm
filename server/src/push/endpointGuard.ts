// Allow-list check of a Web Push endpoint URL (PRD 14, risk R-P3). Pure: it is
// called when a subscription is stored (PUSH-2) and again before every send
// (PUSH-3), so a stored endpoint is never trusted.

export const MAX_ENDPOINT_LENGTH = 2048;

/** Host must equal one of these. */
const EXACT_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com"];
/** Host must end with one of these; the leading dot keeps the match on a label boundary. */
const HOST_SUFFIXES = [
  ".push.apple.com",
  ".push.services.mozilla.com",
  ".notify.windows.com",
];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** True when `endpoint` is an https URL on an allowed push-service host. */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.port !== "" && url.port !== "443") return false;
  // The URL parser lowercases the host; an IPv6 literal keeps its brackets.
  const host = url.hostname;
  if (host.startsWith("[") || IPV4.test(host)) return false;
  return (
    EXACT_HOSTS.includes(host) ||
    HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}
