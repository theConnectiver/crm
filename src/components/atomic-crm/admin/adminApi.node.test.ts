import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeAdminServer } from "../../../../server/test/fixtures/stalwart-admin-server";
import { startTestServer } from "../providers/http/testServer.node";
import { createAdminApi } from "./adminApi";

let server: Awaited<ReturnType<typeof startTestServer>>;
let fake: Awaited<ReturnType<typeof startFakeAdminServer>>;
let api: ReturnType<typeof createAdminApi>;

beforeAll(async () => {
  fake = await startFakeAdminServer();
  server = await startTestServer({
    stalwartAdmin: { url: fake.origin, key: fake.key },
  });
  server.seedUser("admin@cosmohpi.com", "super-admin");
  server.seedUser("colleague@example.test");
  api = createAdminApi({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(async () => {
  await server.close();
  await fake.close();
});

describe("administration API client against the real server", () => {
  it("refuses a plain user with 403 and the signed-out browser with 401", async () => {
    await expect(api.listDomains()).rejects.toMatchObject({ status: 401 });
    server.logInAs("colleague@example.test");
    await expect(api.listDomains()).rejects.toMatchObject({ status: 403 });
    await expect(api.deleteDomain("b")).rejects.toMatchObject({ status: 403 });
  });

  it("lets the super-admin manage a domain and its DKIM key end to end", async () => {
    server.logIn();
    const created = await api.createDomain({
      name: "exemple.fr",
      description: "Test",
    });
    expect((await api.listDomains()).map((d) => d.name)).toEqual([
      "cosmohpi.com",
      "exemple.fr",
    ]);
    const edited = await api.updateDomain(created.id, { enabled: false });
    expect(edited).toMatchObject({ name: "exemple.fr", enabled: false });

    const key = await api.createDkim(created.id, {
      algorithm: "ed25519",
      selector: "crm1",
    });
    expect(key.dnsRecord?.text).toMatch(
      /^crm1\._domainkey\.exemple\.fr\. IN TXT "v=DKIM1; k=ed25519; p=/,
    );
    expect(await api.listDkim(created.id)).toEqual([key]);
    await api.deleteDkim(created.id, key.id);
    expect(await api.listDkim(created.id)).toEqual([]);

    await api.deleteDomain(created.id);
    expect((await api.listDomains()).map((d) => d.name)).toEqual([
      "cosmohpi.com",
    ]);
  });
});
