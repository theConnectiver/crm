export const DOMAIN_TABS = [
  "overview",
  "mx",
  "spf",
  "dkim",
  "dmarc",
  "mta-sts",
  "tls-rpt",
] as const;
export type DomainTab = (typeof DOMAIN_TABS)[number];
export const asDomainTab = (value: string | null): DomainTab =>
  DOMAIN_TABS.find((tab) => tab === value) ?? "overview";
