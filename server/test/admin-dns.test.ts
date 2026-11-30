import { describe, expect, it } from "vitest";
import { checkRecords, parseZone, type DnsResolver } from "../src/admin/dns.ts";
import { makeAdminApp } from "./admin-helpers.ts";

const long = "A".repeat(300);
const ZONE = [
  "; comment",
  "$ORIGIN cosmohpi.com.",
  "cosmohpi.com. 3600 IN MX 10 mail.cosmohpi.com.",
  'cosmohpi.com. 3600 IN TXT "v=spf1 mx -all"',
  `crm1._domainkey.cosmohpi.com. 3600 IN TXT "v=DKIM1; k=rsa; p=${long}"`,
  '_dmarc.cosmohpi.com. 3600 IN TXT "v=DMARC1; p=none" ; trailing comment',
  '_mta-sts.cosmohpi.com. 3600 IN TXT "v=STSv1; id=1"',
  '_smtp._tls.cosmohpi.com. 3600 IN TXT "v=TLSRPTv1; rua=mailto:t@cosmohpi.com"',
  "mail.cosmohpi.com. 300 IN A 192.0.2.10",
].join("\n");

describe("administration: DNS records to publish", () => {
  it("sorts the zone into MX, SPF, DKIM, DMARC, MTA-STS and TLS-RPT", () => {
    const records = parseZone(ZONE, "cosmohpi.com");

    expect(records.map((r) => r.kind)).toEqual([
      "mx",
      "spf",
      "dkim",
      "dmarc",
      "mta-sts",
      "tls-rpt",
      "other",
    ]);
  });

  it("gives the exact text to publish, long TXT values split in 255-character strings", () => {
    const records = parseZone(ZONE, "cosmohpi.com");
    const value = `v=DKIM1; k=rsa; p=${long}`;

    expect(records[0]).toMatchObject({
      name: "cosmohpi.com.",
      ttl: 3600,
      value: "10 mail.cosmohpi.com.",
      text: "cosmohpi.com. IN MX 10 mail.cosmohpi.com.",
    });
    expect(records[1]!.text).toBe('cosmohpi.com. IN TXT "v=spf1 mx -all"');
    expect(records[2]).toMatchObject({
      value,
      text: `crm1._domainkey.cosmohpi.com. IN TXT "${value.slice(0, 255)}" "${value.slice(255)}"`,
    });
    // A comment after the data is not part of the value.
    expect(records[3]!.value).toBe("v=DMARC1; p=none");
  });

  it("serves the records of a domain from the fixture zone", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/domains/b/dns",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      domain: string;
      records: { kind: string; text: string }[];
    };
    expect(body.domain).toBe("cosmohpi.com");
    expect(
      Object.fromEntries(
        body.records
          .filter((r) => r.kind !== "other")
          .map((r) => [r.kind, r.text]),
      ),
    ).toEqual({
      mx: "cosmohpi.com. IN MX 10 mail.cosmohpi.com.",
      spf: 'cosmohpi.com. IN TXT "v=spf1 mx -all"',
      dmarc:
        '_dmarc.cosmohpi.com. IN TXT "v=DMARC1; p=quarantine; rua=mailto:postmaster@cosmohpi.com"',
      "mta-sts": '_mta-sts.cosmohpi.com. IN TXT "v=STSv1; id=20261130T080000"',
      "tls-rpt":
        '_smtp._tls.cosmohpi.com. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@cosmohpi.com"',
    });
  });

  it("answers 404 for an unknown domain and 400 for a malformed id", async () => {
    const { app, root } = await makeAdminApp();

    const missing = await app.inject({
      url: "/api/admin/domains/zz/dns",
      headers: root.headers,
    });
    const bad = await app.inject({
      url: "/api/admin/domains/a%20b/dns",
      headers: root.headers,
    });

    expect(missing.statusCode).toBe(404);
    expect(bad.statusCode).toBe(400);
  });
});

describe("administration: DNS check", () => {
  const resolver = (
    txt: Record<string, string[][] | "missing" | "fail">,
    mx: { exchange: string; priority: number }[] = [],
  ): DnsResolver & { asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      async resolveMx() {
        return mx;
      },
      async resolveTxt(name) {
        asked.push(name);
        const answer = txt[name];
        if (answer === "fail")
          throw Object.assign(new Error("x"), { code: "ESERVFAIL" });
        if (answer === undefined || answer === "missing") {
          throw Object.assign(new Error("x"), { code: "ENODATA" });
        }
        return answer;
      },
    };
  };

  it("reports ok, missing and different records", async () => {
    const records = parseZone(ZONE, "cosmohpi.com");
    const dns = resolver(
      {
        "cosmohpi.com.": [["v=spf1 ", "mx -all"]],
        "_dmarc.cosmohpi.com.": [["v=DMARC1; p=reject"]],
        "crm1._domainkey.cosmohpi.com.": "missing",
        "_mta-sts.cosmohpi.com.": "fail",
      },
      [{ exchange: "MAIL.cosmohpi.com", priority: 10 }],
    );

    const results = await checkRecords(records, "cosmohpi.com", dns);

    expect(Object.fromEntries(results.map((r) => [r.kind, r.status]))).toEqual({
      mx: "ok",
      spf: "ok",
      dkim: "missing",
      dmarc: "different",
      "mta-sts": "error",
      "tls-rpt": "missing",
    });
    expect(results.find((r) => r.kind === "dmarc")!.found).toEqual([
      "v=DMARC1; p=reject",
    ]);
  });

  it("never looks up a name outside the domain", async () => {
    const dns = resolver({});
    const records = parseZone(
      'evil.example.net. 60 IN TXT "v=spf1 -all"\ncosmohpi.com. 60 IN TXT "v=spf1 mx -all"',
      "cosmohpi.com",
    );

    const results = await checkRecords(records, "cosmohpi.com", dns);

    expect(dns.asked).toEqual(["cosmohpi.com."]);
    expect(results.map((r) => r.status)).toEqual(["error", "missing"]);
  });

  it("is served through the app with the resolver of the deployment", async () => {
    const dns = resolver(
      {
        "cosmohpi.com.": [["v=spf1 mx -all"]],
        "_dmarc.cosmohpi.com.": [
          ["v=DMARC1; p=quarantine; rua=mailto:postmaster@cosmohpi.com"],
        ],
        "_mta-sts.cosmohpi.com.": [["v=STSv1; id=20261130T080000"]],
        "_smtp._tls.cosmohpi.com.": [
          ["v=TLSRPTv1; rua=mailto:postmaster@cosmohpi.com"],
        ],
      },
      [{ exchange: "mail.cosmohpi.com", priority: 10 }],
    );
    const { app, root } = await makeAdminApp({ dnsResolver: dns });

    const res = await app.inject({
      url: "/api/admin/domains/b/dns/check",
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ domain: "cosmohpi.com", ok: true });
  });
});
