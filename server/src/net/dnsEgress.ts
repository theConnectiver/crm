import { Resolver } from "node:dns/promises";

// Declared DNS egress (O8, next to the HTTP egress guard in ./egress.ts). The
// only DNS traffic the server produces is the administration DNS check
// (SV-Server): queries to the system resolver, for MX and TXT records, about
// names inside a domain Stalwart manages, with a 3 s timeout and one try.
// Anything else is refused before a query is made. Tested in dns-egress.test.ts.

export const DNS_EGRESS = Object.freeze({
  timeoutMs: 3000,
  tries: 1,
  recordTypes: ["MX", "TXT"] as const,
});

/** The two lookups the check needs: a plain subset of `node:dns/promises`. */
export type DnsResolver = {
  resolveTxt(name: string): Promise<string[][]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
};

export class DnsEgressBlockedError extends Error {
  constructor(name: string) {
    super(`DNS lookup of "${name}" blocked: not inside a managed domain`);
    this.name = "DnsEgressBlockedError";
  }
}

/** System resolver with the declared timeout and number of tries. */
export const createDnsResolver = (
  impl: DnsResolver = new Resolver({
    timeout: DNS_EGRESS.timeoutMs,
    tries: DNS_EGRESS.tries,
  }),
): DnsResolver => ({
  resolveTxt: (name) => impl.resolveTxt(name),
  resolveMx: (name) => impl.resolveMx(name),
});

/** Refuse, before any query, a name that is not the domain or one of its subdomains. */
export function guardDnsResolver(
  resolver: DnsResolver,
  managedDomain: string,
): DnsResolver {
  const domain = managedDomain.toLowerCase().replace(/\.$/, "");
  const check = (name: string): void => {
    const n = name.toLowerCase().replace(/\.$/, "");
    if (n !== domain && !n.endsWith(`.${domain}`)) {
      throw new DnsEgressBlockedError(name);
    }
  };
  return {
    resolveTxt: (name) => (check(name), resolver.resolveTxt(name)),
    resolveMx: (name) => (check(name), resolver.resolveMx(name)),
  };
}
