export class EgressBlockedError extends Error {
  readonly host: string;
  constructor(host: string, reason: string) {
    super(`Outbound request to "${host}" blocked: ${reason}`);
    this.name = "EgressBlockedError";
    this.host = host;
  }
}

export type EgressOptions = {
  /** Bare host names (no scheme, no port) that may be contacted. */
  allowedHosts: readonly string[];
  /** Underlying fetch, replaceable in tests. */
  fetchImpl?: typeof fetch;
  maxRedirects?: number;
};

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Return a fetch that only talks to allowed hosts. The host is checked before
 * any connection is opened, and redirects are followed by hand so every hop is
 * checked: a redirect to a foreign host throws without contacting it.
 */
export function createEgressFetch(options: EgressOptions): typeof fetch {
  const allowed = new Set(options.allowedHosts.map((h) => h.toLowerCase()));
  const doFetch = options.fetchImpl ?? fetch;
  const maxRedirects = options.maxRedirects ?? 5;

  const check = (url: URL): void => {
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new EgressBlockedError(
        url.host,
        `scheme ${url.protocol} not allowed`,
      );
    }
    if (url.username !== "" || url.password !== "") {
      throw new EgressBlockedError(
        url.hostname,
        "credentials in URL not allowed",
      );
    }
    if (!allowed.has(url.hostname.toLowerCase())) {
      throw new EgressBlockedError(url.hostname, "host not in the allowlist");
    }
  };

  return async (input, init) => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    check(url);
    const request = new Request(input, init);
    let method = request.method;
    let headers = new Headers(request.headers);
    let body: ArrayBuffer | null = request.body
      ? await request.arrayBuffer()
      : null;

    for (let hop = 0; ; hop++) {
      check(url);
      const response = await doFetch(url, {
        method,
        headers,
        body,
        redirect: "manual",
        signal: request.signal,
      });
      const location = response.headers.get("location");
      if (!REDIRECT_STATUSES.has(response.status) || location === null) {
        return response;
      }
      if (hop >= maxRedirects) {
        throw new EgressBlockedError(url.hostname, "too many redirects");
      }
      const next = new URL(location, url);
      check(next);
      if (next.host !== url.host) {
        headers = new Headers(headers);
        headers.delete("authorization");
        headers.delete("cookie");
      }
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) &&
          method === "POST")
      ) {
        method = "GET";
        body = null;
        headers.delete("content-type");
        headers.delete("content-length");
      }
      url = next;
    }
  };
}
