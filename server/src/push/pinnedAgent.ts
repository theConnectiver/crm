// Connect-time SSRF pin for push sends (PRD 14, risk R-P3, batch L35).
// The hostname allowlist is not enough alone: a push host can resolve to an
// internal address, or change its answer between a check and the connect
// (DNS rebinding). This agent resolves the host itself, refuses when ANY
// returned address is non-public, and hands the checked address to the
// socket, so the connection goes exactly where the check looked. TLS
// servername stays the hostname (the agent only replaces the DNS lookup).

import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { Agent } from "node:https";
import { isIPv4, isIPv6 } from "node:net";

export type Resolver = (hostname: string) => Promise<LookupAddress[]>;

export const defaultResolver: Resolver = (hostname) =>
  new Promise((resolve, reject) =>
    dnsLookup(hostname, { all: true }, (err, addresses) =>
      err ? reject(err) : resolve(addresses),
    ),
  );

/** [base, prefix length] of the IPv4 ranges that are never a push service. */
const BLOCKED_V4: [number, number][] = [
  [0x00000000, 8], // "this" network, unspecified
  [0x0a000000, 8], // 10/8
  [0x64400000, 10], // 100.64/10 CGNAT
  [0x7f000000, 8], // loopback
  [0xa9fe0000, 16], // link-local, cloud metadata
  [0xac100000, 12], // 172.16/12
  [0xc0000000, 24], // 192.0.0/24 IETF
  [0xc0a80000, 16], // 192.168/16
  [0xc6120000, 15], // 198.18/15 benchmarking
  [0xe0000000, 4], // multicast
  [0xf0000000, 4], // reserved and broadcast
];

const v4ToInt = (ip: string): number =>
  ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0);

const isPublicV4 = (ip: string): boolean => {
  const n = v4ToInt(ip);
  return !BLOCKED_V4.some(([base, bits]) => {
    const size = 2 ** (32 - bits);
    return n >= base && n < base + size;
  });
};

/** Expand an IPv6 literal to 8 hextets; null when malformed. */
type Hextets = [number, number, number, number, number, number, number, number];
function expandV6(ip: string): Hextets | null {
  let text = (ip.split("%")[0] ?? "").toLowerCase();
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  const dotted = tail?.[1];
  if (dotted) {
    const n = v4ToInt(dotted);
    text =
      text.slice(0, -dotted.length) +
      `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const first = halves[0] ?? "";
  const second = halves[1] ?? "";
  const head = first === "" ? [] : first.split(":");
  const rest = halves.length === 2 && second !== "" ? second.split(":") : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const groups = [...head, ...Array<string>(fill).fill("0"), ...rest];
  const out = groups.map((g) => parseInt(g, 16));
  return out.length === 8 && out.every((g) => g >= 0 && g <= 0xffff)
    ? (out as Hextets)
    : null;
}

function isPublicV6(ip: string): boolean {
  const g = expandV6(ip);
  if (!g) return false;
  const embedded = (hi: number, lo: number) =>
    `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible): judge the IPv4 part.
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return isPublicV4(embedded(g[6], g[7]));
  }
  // 64:ff9b::/96 NAT64 embeds an IPv4 address too.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPublicV4(embedded(g[6], g[7]));
  }
  if ((g[0] & 0xfe00) === 0xfc00) return false; // unique-local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return false; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return false; // deprecated site-local
  if ((g[0] & 0xff00) === 0xff00) return false; // multicast
  if (
    g.every((x) => x === 0) ||
    (g.slice(0, 7).every((x) => x === 0) && g[7] === 1)
  ) {
    return false; // unspecified, loopback
  }
  if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // documentation
  if (g[0] === 0x2002) return false; // 6to4 tunnels embed an IPv4 address
  if (g[0] === 0x2001 && g[1] === 0) return false; // Teredo tunnels
  // Only global unicast 2000::/3 is routable on the public Internet.
  return (g[0] & 0xe000) === 0x2000;
}

/** True only for a globally routable unicast address. */
export function isPublicAddress(ip: string): boolean {
  if (isIPv4(ip)) return isPublicV4(ip);
  if (isIPv6(ip)) return isPublicV6(ip);
  return false;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | LookupAddress[],
  family?: number,
) => void;

/** A `lookup` for net.connect: refuses unless every answer is public. */
export function createPinnedLookup(resolver: Resolver = defaultResolver) {
  return (
    hostname: string,
    options: { all?: boolean; family?: number | string },
    callback: LookupCallback,
  ): void => {
    resolver(hostname).then(
      (addresses) => {
        if (
          addresses.length === 0 ||
          addresses.some((a) => !isPublicAddress(a.address))
        ) {
          const err: NodeJS.ErrnoException = new Error(
            "push endpoint resolves to a non-public address",
          );
          err.code = "EPUSHBLOCKED";
          callback(err);
          return;
        }
        const wanted = Number(options.family ?? 0);
        const usable =
          wanted === 4 || wanted === 6
            ? addresses.filter((a) => a.family === wanted)
            : addresses;
        if (usable.length === 0) {
          const err: NodeJS.ErrnoException = new Error(
            "no address of the requested family",
          );
          err.code = "ENOTFOUND";
          callback(err);
          return;
        }
        const pick = usable[0];
        if (options.all || !pick) callback(null, usable);
        else callback(null, pick.address, pick.family);
      },
      (err: NodeJS.ErrnoException) => callback(err),
    );
  };
}

/** https.Agent whose sockets only ever connect to a checked public address. */
export function createPinnedAgent(resolver: Resolver = defaultResolver): Agent {
  // `lookup` is a valid socket option forwarded by https.Agent to net.connect.
  return new Agent({
    lookup: createPinnedLookup(resolver),
  } as ConstructorParameters<typeof Agent>[0]);
}
