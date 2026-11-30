// Example answers of Stalwart 1.2.1 for the SV-System objects (spam settings,
// reports, logs, certificates), typed with the generated types like
// ./objects.ts. Values are made up. `PRIVATE-FIXTURE` marks what the CRM must
// never read or return.

import type {
  AcmeProvider,
  Certificate,
  DmarcExternalReport,
  DmarcInternalReport,
  DmarcReport,
  Log,
  SpamClassifier,
  SpamSettings,
  TlsExternalReport,
  TlsInternalReport,
  TlsReport,
  WithId,
} from "../../../src/stalwart/admin/index.ts";

export const PRIVATE_MARKER = "PRIVATE-FIXTURE";

export const spamSettingsFixture = {
  id: "singleton",
  enable: true,
  greylistFor: 86_400_000,
  maxAttachmentText: 1_048_576,
  maxBodyText: 1_048_576,
  maxMessageText: 4_194_304,
  maxRedirectUrls: 3,
  redirectCacheTtl: 3_600_000,
  redirectTimeout: 5_000,
  scoreDiscard: 15,
  scoreReject: 10,
  scoreSpam: 5,
  spamFilterRulesUrl: null,
  trustContacts: true,
  trustReplies: true,
} satisfies WithId<SpamSettings>;

export const spamClassifierFixture = {
  id: "singleton",
  holdSamplesFor: 2_592_000_000,
  learnHamFromCard: true,
  learnHamFromReply: true,
  learnSpamFromRblHits: 2,
  learnSpamFromTraps: true,
  minHamSamples: 10,
  minSpamSamples: 10,
  // The trained model: large, never a setting, never read by the CRM.
  model: { "@type": "Disabled", note: PRIVATE_MARKER },
  reservoirCapacity: 1_000,
  trainInterval: 86_400_000,
} as unknown as WithId<SpamClassifier>;

const dmarcReport = (overrides: Partial<DmarcReport> = {}): DmarcReport => ({
  dateRangeStart: "2026-11-28T00:00:00Z",
  dateRangeEnd: "2026-11-28T23:59:59Z",
  email: "noreply-dmarc@reporter.example",
  errors: {},
  extensions: {},
  extraContactInfo: null,
  generator: null,
  orgName: "Reporter Inc",
  policyAdkim: "relaxed",
  policyAspf: "relaxed",
  policyDiscoveryMethod: "psl",
  policyDisposition: "quarantine",
  policyDomain: "cosmohpi.com",
  policyFailureReportingOptions: {},
  policyNp: "unspecified",
  policySubdomainDisposition: "unspecified",
  policyTestingMode: false,
  policyVersion: null,
  records: {
    "0": {
      count: 40,
      dkimResults: {},
      envelopeFrom: "cosmohpi.com",
      envelopeTo: null,
      evaluatedDisposition: "none",
      evaluatedDkim: "pass",
      evaluatedSpf: "pass",
      extensions: {},
      headerFrom: "cosmohpi.com",
      policyOverrideReasons: {},
      sourceIp: "203.0.113.5",
      spfResults: {},
    },
    "1": {
      count: 3,
      dkimResults: {},
      envelopeFrom: "evil.example",
      envelopeTo: null,
      evaluatedDisposition: "quarantine",
      evaluatedDkim: "fail",
      evaluatedSpf: "fail",
      extensions: {},
      headerFrom: "cosmohpi.com",
      policyOverrideReasons: {},
      sourceIp: "198.51.100.9",
      spfResults: {},
    },
  },
  reportId: "dmarc-rep-1",
  version: 1,
  ...overrides,
});

const tlsReport = (overrides: Partial<TlsReport> = {}): TlsReport => ({
  contactInfo: null,
  dateRangeStart: "2026-11-28T00:00:00Z",
  dateRangeEnd: "2026-11-28T23:59:59Z",
  organizationName: "TLS Reporter",
  policies: {
    "0": {
      failureDetails: {
        "0": {} as never,
      },
      mxHosts: { "mx.cosmohpi.com": true },
      policyDomain: "cosmohpi.com",
      policyStrings: {},
      policyType: "sts",
      totalFailedSessions: 2,
      totalSuccessfulSessions: 98,
    },
  },
  reportId: "tls-rep-1",
  ...overrides,
});

export const dmarcExternalFixture = {
  id: "dx1",
  expiresAt: "2026-12-28T00:00:00Z",
  from: "noreply-dmarc@reporter.example",
  memberTenantId: null,
  receivedAt: "2026-11-29T03:00:00Z",
  report: dmarcReport(),
  subject: "Report Domain: cosmohpi.com",
  to: { "dmarc@cosmohpi.com": true },
} satisfies WithId<DmarcExternalReport>;

export const dmarcInternalFixture = {
  id: "di1",
  createdAt: "2026-11-30T00:10:00Z",
  deliverAt: "2026-11-30T09:00:00Z",
  domain: "cosmohpi.com",
  policyIdentifier: 7,
  report: dmarcReport({
    orgName: "cosmohpi.com",
    reportId: "dmarc-out-1",
    records: {},
  }),
  rua: { "dmarc@receiver.example": true },
} satisfies WithId<DmarcInternalReport>;

export const tlsExternalFixture = {
  id: "tx1",
  expiresAt: "2026-12-28T00:00:00Z",
  from: "noreply-tls@reporter.example",
  memberTenantId: null,
  receivedAt: "2026-11-29T04:00:00Z",
  report: tlsReport(),
  subject: "TLS report for cosmohpi.com",
  to: { "tls@cosmohpi.com": true },
} satisfies WithId<TlsExternalReport>;

export const tlsInternalFixture = {
  id: "ti1",
  createdAt: "2026-11-30T00:20:00Z",
  deliverAt: "2026-11-30T09:30:00Z",
  domain: "cosmohpi.com",
  httpRua: {},
  mailRua: { "tls@receiver.example": true },
  policyIdentifiers: { p1: true },
  report: tlsReport({ organizationName: null, reportId: "tls-out-1" }),
} satisfies WithId<TlsInternalReport>;

const at = (minutes: number) =>
  new Date(Date.UTC(2026, 10, 30, 8, minutes)).toISOString();

export const logFixtures: WithId<Log>[] = [
  {
    id: "l1",
    timestamp: at(0),
    level: "info",
    event: "smtp.connection-start",
    details: "Connection from 203.0.113.5",
  },
  {
    id: "l2",
    timestamp: at(5),
    level: "warn",
    event: "smtp.rate-limit-exceeded",
    details: "Too many messages from 198.51.100.9",
  },
  {
    id: "l3",
    timestamp: at(10),
    level: "error",
    event: "auth.failed",
    details: "Authentication failed for bob@cosmohpi.com",
  },
  {
    id: "l4",
    timestamp: at(15),
    level: "info",
    event: "imap.connection-start",
    details: "IMAP session for alice@cosmohpi.com",
  },
  {
    id: "l5",
    timestamp: at(20),
    level: "error",
    event: "smtp.rate-limit-exceeded",
    details: "Header Authorization: Bearer abcdef0123456789SECRET rejected",
  },
] as WithId<Log>[];

export const certificateFixtures = (now: number) =>
  [
    {
      id: "c-ok",
      issuer: "CN=Fixture CA",
      notValidBefore: new Date(now - 30 * 86_400_000).toISOString(),
      notValidAfter: new Date(now + 60 * 86_400_000).toISOString(),
      subjectAlternativeNames: { "mail.cosmohpi.com": true },
      certificate: { "@type": "Text", value: PRIVATE_MARKER },
      privateKey: { "@type": "Text", secret: PRIVATE_MARKER },
    },
    {
      id: "c-soon",
      issuer: "CN=Fixture CA",
      notValidBefore: new Date(now - 80 * 86_400_000).toISOString(),
      notValidAfter: new Date(now + 5 * 86_400_000).toISOString(),
      subjectAlternativeNames: {
        "old.cosmohpi.com": true,
        "*.cosmohpi.com": true,
      },
      certificate: { "@type": "Text", value: PRIVATE_MARKER },
      privateKey: { "@type": "Text", secret: PRIVATE_MARKER },
    },
    {
      id: "c-gone",
      issuer: "CN=Fixture CA",
      notValidBefore: new Date(now - 200 * 86_400_000).toISOString(),
      notValidAfter: new Date(now - 2 * 86_400_000).toISOString(),
      subjectAlternativeNames: { "gone.cosmohpi.com": true },
      certificate: { "@type": "Text", value: PRIVATE_MARKER },
      privateKey: { "@type": "Text", secret: PRIVATE_MARKER },
    },
  ] as unknown as WithId<Certificate>[];

export const acmeFixture = {
  id: "acme1",
  accountHashPrefix: null,
  accountKey: PRIVATE_MARKER,
  accountUri: "https://acme.example/acct/1",
  caaIdentities: {},
  challengeType: "Http01",
  contact: { "admin@cosmohpi.com": true },
  description: "Fixture ACME",
  directory: "https://acme.example/directory",
  eabHmacKey: null,
  eabKeyId: null,
  issuerDomainNames: {},
  memberTenantId: null,
  preferredChain: null,
  renewBefore: "R23",
  reuseKey: false,
} satisfies WithId<AcmeProvider>;
