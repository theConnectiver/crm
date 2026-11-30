import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import { PRIVATE_MARKER } from "./fixtures/stalwart-admin/system-objects.ts";

describe("administration: DMARC and TLS-RPT reports", () => {
  it("lists the received DMARC reports of the fixture with their pass and fail counts", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/reports/dmarc/received",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      total: 1,
      items: [
        {
          id: "dx1",
          family: "dmarc",
          direction: "received",
          organization: "Reporter Inc",
          reportId: "dmarc-rep-1",
          domain: "cosmohpi.com",
          from: "noreply-dmarc@reporter.example",
          subject: "Report Domain: cosmohpi.com",
          at: "2026-11-29T03:00:00Z",
          deliverAt: null,
          dateRangeStart: "2026-11-28T00:00:00Z",
          dateRangeEnd: "2026-11-28T23:59:59Z",
          passed: 40,
          failed: 3,
        },
      ],
    });
  });

  it("shows one DMARC report with its records", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/reports/dmarc/received/dx1",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().records).toEqual([
      {
        sourceIp: "203.0.113.5",
        count: 40,
        headerFrom: "cosmohpi.com",
        envelopeFrom: "cosmohpi.com",
        disposition: "none",
        dkim: "pass",
        spf: "pass",
      },
      {
        sourceIp: "198.51.100.9",
        count: 3,
        headerFrom: "cosmohpi.com",
        envelopeFrom: "evil.example",
        disposition: "quarantine",
        dkim: "fail",
        spf: "fail",
      },
    ]);
  });

  it("lists the outgoing DMARC reports with their delivery time", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/reports/dmarc/outgoing",
      headers: root.headers,
    });
    expect(res.json().items).toMatchObject([
      {
        id: "di1",
        direction: "outgoing",
        domain: "cosmohpi.com",
        at: "2026-11-30T00:10:00Z",
        deliverAt: "2026-11-30T09:00:00Z",
        from: null,
      },
    ]);
  });

  it("lists TLS-RPT reports and shows the policies of one", async () => {
    const { app, root } = await makeAdminApp();
    const list = await app.inject({
      url: "/api/admin/reports/tls/received",
      headers: root.headers,
    });
    expect(list.json().items).toMatchObject([
      {
        id: "tx1",
        family: "tls",
        organization: "TLS Reporter",
        domain: "cosmohpi.com",
        passed: 98,
        failed: 2,
      },
    ]);
    const one = await app.inject({
      url: "/api/admin/reports/tls/received/tx1",
      headers: root.headers,
    });
    expect(one.json().policies).toEqual([
      {
        domain: "cosmohpi.com",
        type: "sts",
        mxHosts: ["mx.cosmohpi.com"],
        successful: 98,
        failed: 2,
        failureDetails: 1,
      },
    ]);
    const outgoing = await app.inject({
      url: "/api/admin/reports/tls/outgoing",
      headers: root.headers,
    });
    expect(outgoing.json().items).toMatchObject([
      { id: "ti1", direction: "outgoing", organization: null },
    ]);
  });

  it("pages with limit and position, and says how many reports exist", async () => {
    const { app, root, fake } = await makeAdminApp();
    fake.seed("x:DmarcExternalReport", {
      ...fake.objects("x:DmarcExternalReport")[0]!,
      id: "dx2",
      receivedAt: "2026-11-30T03:00:00Z",
    });
    const first = await app.inject({
      url: "/api/admin/reports/dmarc/received?limit=1",
      headers: root.headers,
    });
    expect(first.json().total).toBe(2);
    expect(first.json().items).toHaveLength(1);
    const second = await app.inject({
      url: "/api/admin/reports/dmarc/received?limit=1&position=1",
      headers: root.headers,
    });
    expect(second.json().items[0].id).not.toBe(first.json().items[0].id);
  });

  it("answers 404 for an unknown report and 400 for an unknown family", async () => {
    const { app, root } = await makeAdminApp();
    expect(
      (
        await app.inject({
          url: "/api/admin/reports/dmarc/received/nope",
          headers: root.headers,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          url: "/api/admin/reports/spf/received",
          headers: root.headers,
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe("administration: server logs", () => {
  const get = async (query: string) => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: `/api/admin/logs${query}`,
      headers: root.headers,
    });
    return res;
  };

  it("returns the lines newest first with no filter", async () => {
    const res = await get("");
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.lines.map((l: { event: string }) => l.event)).toEqual([
      "smtp.rate-limit-exceeded",
      "imap.connection-start",
      "auth.failed",
      "smtp.rate-limit-exceeded",
      "smtp.connection-start",
    ]);
    expect(body).toMatchObject({ scanned: 5, total: 5, partial: false });
  });

  it("returns only the lines that match the level", async () => {
    const lines = (await get("?level=error")).json().lines;
    expect(lines).toHaveLength(2);
    expect(lines.every((l: { level: string }) => l.level === "error")).toBe(
      true,
    );
  });

  it("returns only the lines of an event prefix and a text, combined", async () => {
    const lines = (await get("?event=smtp.&q=BOB")).json().lines;
    expect(lines).toEqual([]);
    const smtp = (await get("?event=smtp.")).json().lines;
    expect(smtp).toHaveLength(3);
    expect(
      smtp.every((l: { event: string }) => l.event.startsWith("smtp.")),
    ).toBe(true);
    const text = (await get("?q=bob@cosmohpi")).json().lines;
    expect(text).toMatchObject([{ event: "auth.failed" }]);
  });

  it("returns only the lines inside a time range and honours the limit", async () => {
    const ranged = (
      await get("?from=2026-11-30T08:05:00Z&to=2026-11-30T08:15:00Z")
    ).json().lines;
    expect(ranged.map((l: { event: string }) => l.event)).toEqual([
      "imap.connection-start",
      "auth.failed",
      "smtp.rate-limit-exceeded",
    ]);
    expect((await get("?limit=2")).json().lines).toHaveLength(2);
  });

  it("returns nothing, not everything, when no line matches", async () => {
    const body = (await get("?q=no-such-text")).json();
    expect(body.lines).toEqual([]);
    expect(body.scanned).toBe(5);
  });

  it("masks a credential that slipped into a log line", async () => {
    const res = await get("?q=authorization");
    expect(res.json().lines[0].details).toBe(
      "Header Authorization: Bearer [redacted] rejected",
    );
    expect(res.body).not.toContain("abcdef0123456789SECRET");
  });

  it("refuses a malformed filter (400)", async () => {
    for (const query of [
      "?level=loud",
      "?from=yesterday",
      "?event=a%20b",
      "?limit=0",
    ]) {
      expect((await get(query)).statusCode, query).toBe(400);
    }
  });

  it("flags a partial window when the server holds more lines than were scanned", async () => {
    const { app, root, fake } = await makeAdminApp();
    for (let i = 0; i < 2100; i++) {
      fake.seed("x:Log", {
        id: `bulk${i}`,
        timestamp: "2026-11-29T00:00:00Z",
        level: "debug",
        event: "smtp.connection-start",
        details: "bulk",
      });
    }
    const body = (
      await app.inject({ url: "/api/admin/logs", headers: root.headers })
    ).json();
    expect(body).toMatchObject({ scanned: 2000, total: 2105, partial: true });
  });
});

describe("administration: certificates", () => {
  it("lists the certificates with their expiry status and the ACME providers", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/certificates",
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    const { certificates, acmeProviders } = res.json();
    expect(
      certificates.map((c: { id: string; status: string }) => [c.id, c.status]),
    ).toEqual([
      ["c-gone", "expired"],
      ["c-soon", "expiring"],
      ["c-ok", "valid"],
    ]);
    expect(certificates[1]).toMatchObject({
      issuer: "CN=Fixture CA",
      names: ["*.cosmohpi.com", "old.cosmohpi.com"],
      daysLeft: 4,
    });
    expect(certificates[0].daysLeft).toBeLessThan(0);
    expect(acmeProviders).toEqual([
      {
        id: "acme1",
        description: "Fixture ACME",
        directory: "https://acme.example/directory",
        challengeType: "Http01",
        contacts: ["admin@cosmohpi.com"],
        renewBefore: "R23",
      },
    ]);
  });

  it("neither asks for nor returns a private key, a PEM text or an ACME account key", async () => {
    const { app, root, fake } = await makeAdminApp();
    const res = await app.inject({
      url: "/api/admin/certificates",
      headers: root.headers,
    });
    expect(res.body).not.toContain(PRIVATE_MARKER);
    expect(res.body).not.toMatch(/privateKey|accountKey|BEGIN/);
    const gets = fake.requests.filter((r) => {
      const text = JSON.stringify(r.body ?? "");
      return (
        text.includes("x:Certificate/get") ||
        text.includes("x:AcmeProvider/get")
      );
    });
    expect(gets).toHaveLength(2);
    for (const r of gets) {
      const text = JSON.stringify(r.body);
      expect(text).toContain('"properties"');
      expect(text).not.toMatch(
        /privateKey|"certificate"|accountKey|eabHmacKey/,
      );
    }
  });
});
