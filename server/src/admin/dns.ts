import { Resolver } from "node:dns/promises";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { applyPolicy } from "../auth/policy.ts";
import type { Domain, WithId } from "../stalwart/admin/index.ts";
import { adminErrors, stalwartId } from "./domains.ts";
import { adminClient, notFound, viaStalwart } from "./shared.ts";

// DNS records to publish for a domain (SV-Server). Stalwart computes the zone
// (`Domain.dnsZoneFile`, server-set); this module reads it, sorts the records
// by purpose and, on request, compares each with what the public DNS answers.

export const DNS_KINDS = [
  "mx",
  "spf",
  "dkim",
  "dmarc",
  "mta-sts",
  "tls-rpt",
  "other",
] as const;
export type DnsKind = (typeof DNS_KINDS)[number];

export type ZoneRecord = {
  kind: DnsKind;
  name: string;
  type: string;
  ttl: number | null;
  /** MX: "10 host."; TXT: the strings joined; others: the data as written. */
  value: string;
  /** Zone-file line without the TTL; long TXT split in 255-character strings. */
  text: string;
};

type Token = { text: string; quoted: boolean };

/** Words and quoted strings of one zone line, comment dropped. */
function tokenize(line: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /"((?:[^"\\]|\\.)*)"|;.*$|(\S+)/g;
  for (const m of line.matchAll(pattern)) {
    if (m[1] !== undefined) {
      tokens.push({ text: m[1].replace(/\\(.)/g, "$1"), quoted: true });
    } else if (m[2] !== undefined) {
      tokens.push({ text: m[2], quoted: false });
    }
  }
  return tokens;
}

/** DNS TXT strings are limited to 255 characters: split, quote, join. */
const zoneString = (value: string): string =>
  (value.match(/.{1,255}/g) ?? [""])
    .map((s) => `"${s.replace(/[\\"]/g, "\\$&")}"`)
    .join(" ");

const fullName = (raw: string, origin: string): string => {
  const name = raw.toLowerCase();
  if (name === "@") return `${origin}.`;
  return name.endsWith(".") ? name : `${name}.${origin}.`;
};

function kindOf(type: string, name: string, value: string): DnsKind {
  if (type === "MX") return "mx";
  if (type !== "TXT") return "other";
  if (name.includes("._domainkey.")) return "dkim";
  if (name.startsWith("_dmarc.")) return "dmarc";
  if (name.startsWith("_mta-sts.")) return "mta-sts";
  if (name.startsWith("_smtp._tls.")) return "tls-rpt";
  if (/^v=spf1(\s|$)/i.test(value)) return "spf";
  return "other";
}

/** Read the records of a zone file as Stalwart writes it. Lines it cannot read are skipped. */
export function parseZone(zone: string, origin: string): ZoneRecord[] {
  const records: ZoneRecord[] = [];
  for (const line of zone.split(/\r?\n/)) {
    // A line that starts with a space inherits the previous name: not produced
    // by Stalwart, skipped. So are comments and directives.
    if (/^[\s;$]/.test(line) || line === "") continue;
    const tokens = tokenize(line);
    const owner = tokens.shift();
    if (!owner || owner.quoted) continue;
    let ttl: number | null = null;
    if (tokens[0] && /^\d+$/.test(tokens[0].text)) {
      ttl = Number(tokens.shift()!.text);
    }
    if (tokens[0]?.text.toUpperCase() === "IN") tokens.shift();
    const typeToken = tokens.shift();
    if (!typeToken || tokens.length === 0) continue;
    const type = typeToken.text.toUpperCase();
    const name = fullName(owner.text, origin);
    const value =
      type === "TXT"
        ? tokens.map((t) => t.text).join("")
        : tokens.map((t) => t.text).join(" ");
    const rdata = type === "TXT" ? zoneString(value) : value;
    records.push({
      kind: kindOf(type, name, value),
      name,
      type,
      ttl,
      value,
      text: `${name} IN ${type} ${rdata}`,
    });
  }
  return records;
}

// ---- Live check ----------------------------------------------------------

/** The two lookups the check needs: a plain subset of `node:dns/promises`. */
export type DnsResolver = {
  resolveTxt(name: string): Promise<string[][]>;
  resolveMx(name: string): Promise<{ exchange: string; priority: number }[]>;
};

/** System resolver, short timeout, one attempt: the check must not hang a request. */
export const createDnsResolver = (): DnsResolver => {
  const resolver = new Resolver({ timeout: 3000, tries: 1 });
  return {
    resolveTxt: (name) => resolver.resolveTxt(name),
    resolveMx: (name) => resolver.resolveMx(name),
  };
};

const CHECKED_KINDS: readonly DnsKind[] = [
  "mx",
  "spf",
  "dkim",
  "dmarc",
  "mta-sts",
  "tls-rpt",
];
/** Most records looked up in one check. */
export const MAX_CHECKED_RECORDS = 40;

const normalize = (kind: DnsKind, value: string): string => {
  const spaced = value.replace(/\s+/g, " ").trim();
  if (kind === "mx") return spaced.toLowerCase().replace(/\.$/, "");
  // A DKIM key may be split with spaces by some zone editors.
  return kind === "dkim" ? spaced.replaceAll(" ", "") : spaced;
};

export type CheckStatus = "ok" | "missing" | "different" | "error";
export type CheckResult = {
  kind: DnsKind;
  name: string;
  type: string;
  expected: string;
  status: CheckStatus;
  /** What the public DNS answered, for a `different` record. */
  found: string[];
};

const MISSING_CODES = new Set(["ENODATA", "ENOTFOUND", "NXDOMAIN"]);

async function lookup(
  resolver: DnsResolver,
  record: ZoneRecord,
): Promise<{ found: string[] } | { error: true }> {
  try {
    if (record.type === "MX") {
      const answers = await resolver.resolveMx(record.name);
      return {
        found: answers.map((a) => `${a.priority} ${a.exchange}`),
      };
    }
    const answers = await resolver.resolveTxt(record.name);
    return { found: answers.map((chunks) => chunks.join("")) };
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && MISSING_CODES.has(code)) {
      return { found: [] };
    }
    return { error: true };
  }
}

export async function checkRecords(
  records: ZoneRecord[],
  domainName: string,
  resolver: DnsResolver,
): Promise<CheckResult[]> {
  const wanted = records
    .filter((r) => CHECKED_KINDS.includes(r.kind))
    .slice(0, MAX_CHECKED_RECORDS);
  return Promise.all(
    wanted.map(async (record): Promise<CheckResult> => {
      const base = {
        kind: record.kind,
        name: record.name,
        type: record.type,
        expected: record.value,
      };
      // Only names inside the domain are looked up: the zone text comes from
      // Stalwart, but nothing outside the domain is ever queried.
      const inside =
        record.name === `${domainName}.` ||
        record.name.endsWith(`.${domainName}.`);
      if (!inside) return { ...base, status: "error", found: [] };
      const answer = await lookup(resolver, record);
      if ("error" in answer) return { ...base, status: "error", found: [] };
      const expected = normalize(record.kind, record.value);
      const found = answer.found.map((v) => normalize(record.kind, v));
      if (found.length === 0) return { ...base, status: "missing", found: [] };
      return {
        ...base,
        status: found.includes(expected) ? "ok" : "different",
        found: found.includes(expected) ? [] : answer.found,
      };
    }),
  );
}

// ---- Routes --------------------------------------------------------------

export const zoneRecordSchema = z.object({
  kind: z.enum(DNS_KINDS),
  name: z.string(),
  type: z.string(),
  ttl: z.number().nullable(),
  value: z.string(),
  text: z.string(),
});
const dnsViewSchema = z.object({
  domainId: z.string(),
  domain: z.string(),
  records: z.array(zoneRecordSchema),
});
const checkSchema = z.object({
  domainId: z.string(),
  domain: z.string(),
  checkedAt: z.string(),
  /** True when every checked record is published as expected. */
  ok: z.boolean(),
  results: z.array(
    z.object({
      kind: z.enum(DNS_KINDS),
      name: z.string(),
      type: z.string(),
      expected: z.string(),
      status: z.enum(["ok", "missing", "different", "error"]),
      found: z.array(z.string()),
    }),
  ),
});
const params = z.strictObject({ id: stalwartId });

/** DNS records to publish and their check (SV-Server). Read only. */
export async function dnsRoutes(
  app: FastifyInstance,
  {
    dnsResolver = createDnsResolver(),
    now = () => new Date(),
  }: { dnsResolver?: DnsResolver; now?: () => Date },
): Promise<void> {
  applyPolicy(app, "super-admin");
  const r = app.withTypeProvider<ZodTypeProvider>();
  const tags = ["admin"];

  const loadZone = async (request: FastifyRequest, id: string) => {
    const { list } = await viaStalwart(() =>
      adminClient(request).get("x:Domain", [id], {
        properties: ["name", "dnsZoneFile"],
      }),
    );
    const domain = list[0] as Partial<WithId<Domain>> | undefined;
    if (!domain?.name) throw notFound("Domain");
    return {
      domain: domain.name,
      records: parseZone(domain.dnsZoneFile ?? "", domain.name),
    };
  };

  r.get(
    "/api/admin/domains/:id/dns",
    {
      schema: {
        tags,
        summary:
          "DNS records to publish for a domain: MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT",
        params,
        response: { 200: dnsViewSchema, ...adminErrors },
      },
    },
    async (request) => ({
      domainId: request.params.id,
      ...(await loadZone(request, request.params.id)),
    }),
  );

  r.get(
    "/api/admin/domains/:id/dns/check",
    {
      schema: {
        tags,
        summary:
          "Compare each record to publish with what the public DNS answers",
        params,
        response: { 200: checkSchema, ...adminErrors },
      },
    },
    async (request) => {
      const { domain, records } = await loadZone(request, request.params.id);
      const results = await checkRecords(records, domain, dnsResolver);
      return {
        domainId: request.params.id,
        domain,
        checkedAt: now().toISOString(),
        ok: results.length > 0 && results.every((x) => x.status === "ok"),
        results,
      };
    },
  );
}
