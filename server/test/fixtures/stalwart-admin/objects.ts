// Example answers of Stalwart 1.2.1 administration `get` calls, typed with the
// generated types: a schema change that renames or drops a property fails the
// type check here before it fails in production. Values are made up.

import type {
  Account,
  Domain,
  QueuedMessage,
  WithId,
} from "../../../src/stalwart/admin/index.ts";

export const domainFixture = {
  id: "b",
  name: "cosmohpi.com",
  aliases: {},
  allowRelaying: false,
  allowScimProvisioning: false,
  catchAllAddress: null,
  certificateManagement: { "@type": "Manual" },
  createdAt: "2026-11-01T08:00:00Z",
  description: "Main domain",
  directoryId: null,
  dkimManagement: {
    "@type": "Automatic",
    algorithms: { Dkim1Ed25519Sha256: true, Dkim1RsaSha256: true },
    deleteAfter: 2592000000,
    retireAfter: 604800000,
    rotateAfter: 7776000000,
    selectorTemplate: "v{version}-{algorithm}-{date-%Y%m%d}",
  },
  dnsManagement: { "@type": "Manual" },
  dnsZoneFile: [
    "; zone cosmohpi.com",
    "cosmohpi.com. 3600 IN MX 10 mail.cosmohpi.com.",
    'cosmohpi.com. 3600 IN TXT "v=spf1 mx -all"',
    '_dmarc.cosmohpi.com. 3600 IN TXT "v=DMARC1; p=quarantine; rua=mailto:postmaster@cosmohpi.com"',
    '_mta-sts.cosmohpi.com. 3600 IN TXT "v=STSv1; id=20261130T080000"',
    '_smtp._tls.cosmohpi.com. 3600 IN TXT "v=TLSRPTv1; rua=mailto:postmaster@cosmohpi.com"',
    "_submissions._tcp.cosmohpi.com. 3600 IN SRV 0 1 465 mail.cosmohpi.com.",
    "",
  ].join("\n"),
  enable: true,
  logo: null,
  memberTenantId: null,
  reportAddressUri: "mailto:postmaster",
  subAddressing: { "@type": "Enabled" },
} satisfies WithId<Domain>;

export const accountFixture = {
  "@type": "User",
  id: "d",
  name: "alice",
  aliases: {},
  createdAt: "2026-11-02T09:30:00Z",
  credentials: {
    "0": {
      "@type": "Password",
      allowedIps: {},
      credentialId: "c1",
      expiresAt: null,
      otpUrl: null,
      secret: "$argon2id$v=19$m=19456,t=2,p=1$fixture$hash",
    },
  },
  description: "Alice",
  domainId: "b",
  emailAddress: "alice@cosmohpi.com",
  encryptionAtRest: { "@type": "Disabled" },
  externalId: null,
  locale: "en-US",
  memberGroupIds: {},
  memberTenantId: null,
  permissions: { "@type": "Inherit" },
  quotas: { maxDiskQuota: 1073741824 },
  roles: { "@type": "User" },
  timeZone: null,
  usedDiskQuota: 4096,
} satisfies WithId<Account>;

export const queuedMessageFixture = {
  id: "q1",
  blobId: "blob-1",
  createdAt: "2026-11-30T07:00:00Z",
  envId: null,
  flags: { authenticated: true },
  nextNotify: null,
  nextRetry: "2026-11-30T07:05:00Z",
  priority: 0,
  receivedFromIp: "172.30.251.5",
  receivedViaPort: 587,
  recipients: {
    "bob@example.org": {
      expires: { "@type": "Ttl", expiresAt: "2026-12-05T07:00:00Z" },
      flags: {},
      notifyCount: 0,
      notifyDue: "2026-11-30T07:00:00Z",
      orcpt: null,
      queueName: "remote",
      retryCount: 1,
      retryDue: "2026-11-30T07:05:00Z",
      status: { "@type": "Scheduled" },
    },
  },
  returnPath: "alice@cosmohpi.com",
  size: 2048,
} satisfies WithId<QueuedMessage>;
