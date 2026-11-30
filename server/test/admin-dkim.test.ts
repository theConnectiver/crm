import { describe, expect, it } from "vitest";
import { makeAdminApp } from "./admin-helpers.ts";
import { fixturePublicKey } from "./fixtures/stalwart-admin-server.ts";

describe("administration: DKIM", () => {
  it("generates a key in the fixture and shows the DNS record to publish", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
      payload: { algorithm: "rsa", selector: "crm1" },
    });
    expect(res.statusCode).toBe(201);
    const key = res.json();
    const publicKey = fixturePublicKey("Dkim1RsaSha256", "crm1", "b", key.id);
    const txt = `v=DKIM1; k=rsa; p=${publicKey}`;
    expect(key).toMatchObject({
      domainId: "b",
      selector: "crm1",
      algorithm: "Dkim1RsaSha256",
      dnsRecord: {
        name: "crm1._domainkey.cosmohpi.com.",
        type: "TXT",
        value: `v=DKIM1; k=rsa; p=${publicKey}`,
        text: `crm1._domainkey.cosmohpi.com. IN TXT "${txt.slice(0, 255)}" "${txt.slice(255)}"`,
      },
    });
    const list = await app.inject({
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
    });
    expect(list.json()).toEqual([key]);
    const one = await app.inject({
      url: `/api/admin/domains/b/dkim/${key.id}`,
      headers: root.headers,
    });
    expect(one.json()).toEqual(key);
  });

  it("uses k=ed25519 for an Ed25519 key and a default selector", async () => {
    const { app, root } = await makeAdminApp();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
      payload: { algorithm: "ed25519" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().selector).toMatch(/^ed25519-\d{8}$/);
    expect(res.json().dnsRecord.text).toMatch(
      /^ed25519-\d{8}\._domainkey\.cosmohpi\.com\. IN TXT "v=DKIM1; k=ed25519; p=[^"]{44}"$/,
    );
  });

  it("splits a long public key into TXT strings of at most 255 characters", async () => {
    const { app, root } = await makeAdminApp();
    // The fake's RSA public key has the length of a real RSA-2048 one (392).
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
      payload: { algorithm: "rsa", selector: "crm1" },
    });
    const { text, value } = res.json().dnsRecord as {
      text: string;
      value: string;
    };
    const strings = [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
    expect(strings.every((s) => s.length <= 255)).toBe(true);
    expect(strings.join("")).toBe(value);
    expect(value.length).toBeGreaterThan(255);
  });

  it("never returns the private key", async () => {
    const { app, root } = await makeAdminApp();
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
      payload: { algorithm: "rsa", selector: "crm1" },
    });
    const list = await app.inject({
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
    });
    for (const body of [created.body, list.body]) {
      expect(body).not.toMatch(/PRIVATE|privateKey/);
    }
  });

  it("asks Stalwart for the public properties only, never the private key", async () => {
    const { app, root, fake } = await makeAdminApp();
    await app.inject({
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
    });
    const gets = fake.requests.filter((r) =>
      JSON.stringify(r.body ?? "").includes("x:DkimSignature/get"),
    );
    expect(gets.length).toBeGreaterThan(0);
    for (const r of gets) {
      expect(JSON.stringify(r.body)).toContain('"properties"');
      expect(JSON.stringify(r.body)).not.toContain("privateKey");
    }
  });

  it("refuses a bad selector (400) and an unknown domain (404)", async () => {
    const { app, root } = await makeAdminApp();
    const post = (url: string, payload: object) =>
      app.inject({ method: "POST", url, headers: root.headers, payload });
    expect(
      (await post("/api/admin/domains/b/dkim", { selector: "bad selector" }))
        .statusCode,
    ).toBe(400);
    expect((await post("/api/admin/domains/zz/dkim", {})).statusCode).toBe(404);
    expect(
      (
        await app.inject({
          url: "/api/admin/domains/zz/dkim",
          headers: root.headers,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("deletes a key after writing the audit entry, without a private key in the snapshot", async () => {
    const { app, root, db } = await makeAdminApp();
    const { id } = (
      await app.inject({
        method: "POST",
        url: "/api/admin/domains/b/dkim",
        headers: root.headers,
        payload: { algorithm: "rsa", selector: "crm1" },
      })
    ).json();
    const res = await app.inject({
      method: "DELETE",
      url: `/api/admin/domains/b/dkim/${id}`,
      headers: root.headers,
    });
    expect(res.statusCode).toBe(204);
    const rows = db
      .prepare(
        "select action, before_json from audit_log where entity = 'stalwart_dkim' order by id",
      )
      .all() as { action: string; before_json: string | null }[];
    expect(rows.map((r) => r.action)).toEqual(["create", "delete"]);
    expect(JSON.parse(rows[1]!.before_json!)).toMatchObject({
      id,
      selector: "crm1",
    });
    expect(rows[1]!.before_json).not.toMatch(/PRIVATE|privateKey/);
    const list = await app.inject({
      url: "/api/admin/domains/b/dkim",
      headers: root.headers,
    });
    expect(list.json()).toEqual([]);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/admin/domains/b/dkim/${id}`,
          headers: root.headers,
        })
      ).statusCode,
    ).toBe(404);
  });
});
