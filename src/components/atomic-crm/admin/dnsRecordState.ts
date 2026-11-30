import type { CheckStatus, DnsCheck, DnsKind, DnsRecord } from "./serverApi";

export const KIND_LABEL: Record<DnsKind, string> = {
  mx: "MX",
  spf: "SPF",
  dkim: "DKIM",
  dmarc: "DMARC",
  "mta-sts": "MTA-STS",
  "tls-rpt": "TLS-RPT",
  other: "DNS",
};

export type RecordState = CheckStatus | "unknown";

/** What the last check said about one record, matched on kind, name and type. */
export const stateOf = (
  record: DnsRecord,
  check: DnsCheck | undefined,
): { state: RecordState; found: string[] } => {
  const result = check?.results.find(
    (r) =>
      r.kind === record.kind &&
      r.name === record.name &&
      r.type === record.type,
  );
  return result
    ? { state: result.status, found: result.found }
    : { state: "unknown", found: [] };
};
