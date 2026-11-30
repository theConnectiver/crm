// The administration client talks to Stalwart over the server's internal
// network only. A host name that resolves on the public Internet is refused
// unless the operator lists it in STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS: the
// key must never travel over the public network by a configuration slip.
//
// The check is on the name, not on DNS answers: it stops a copy-pasted public
// URL, not a hostile DNS server (the operator controls the configuration).

const PRIVATE_SUFFIXES = [".internal", ".local", ".localhost", ".lan"];

function isPrivateIpv4(host: string): boolean | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return null;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateIpv6(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "").toLowerCase();
  return (
    bare === "::1" ||
    bare.startsWith("fc") ||
    bare.startsWith("fd") ||
    /^fe[89ab]/.test(bare)
  );
}

/** True for loopback, private ranges, single-label (Docker) and local names. */
export function isInternalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host.startsWith("[") || host.includes(":")) return isPrivateIpv6(host);
  const ipv4 = isPrivateIpv4(host);
  if (ipv4 !== null) return ipv4;
  if (!host.includes(".")) return true;
  return PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** Returns a problem description, or null when the URL may be used. */
export function internalUrlProblem(
  url: string,
  allowedPublicHosts: readonly string[],
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "is not a valid URL";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return "must use http or https";
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return "must not contain credentials";
  }
  if (
    isInternalHost(parsed.hostname) ||
    allowedPublicHosts.includes(parsed.hostname.toLowerCase())
  ) {
    return null;
  }
  return (
    `host "${parsed.hostname}" is not an internal address; ` +
    "list it in STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS to allow it"
  );
}
