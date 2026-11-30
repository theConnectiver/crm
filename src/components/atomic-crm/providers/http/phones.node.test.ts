import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpClient } from "./httpClient";
import { startTestServer } from "./testServer.node";
import { createPhonesApi } from "../../phones/phonesApi";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "../../../../../server/test/fixtures/stalwart-admin-server";

// The devices client against the real server app and the Stalwart
// administration fixture. The test server names a user's account
// `acc-<email>`.
let stalwart: FakeAdminServer;
let server: Awaited<ReturnType<typeof startTestServer>>;
let api: ReturnType<typeof createPhonesApi>;

const ME = "alice@example.test";
const OTHER = "bob@example.test";

beforeAll(async () => {
  stalwart = await startFakeAdminServer();
  server = await startTestServer({
    extraEnv: {
      STALWART_INTERNAL_URL: stalwart.origin,
      STALWART_ADMIN_KEY: stalwart.key,
    },
  });
  server.seedUser(ME);
  server.seedUser(OTHER);
  server.logIn({ subject: "acc-alice", email: ME });
  api = createPhonesApi(
    createHttpClient({ baseUrl: server.baseUrl, fetchImpl: server.fetchImpl }),
  );
});
afterAll(async () => {
  await server.close();
  await stalwart.close();
});

describe("devices through the HTTP client", () => {
  it("creates a device, shows the secret once, lists name and date, then revokes it", async () => {
    const { accountId, email } = await api.account();
    expect(email).toBe(ME);

    const made = await api.create(accountId, "iPhone de Marie");
    expect(made.secret).not.toBe("");
    expect(stalwart.appPasswordAccepted(accountId, made.secret)).toBe(true);

    const listed = await api.list(accountId);
    expect(listed).toEqual([
      {
        id: made.id,
        description: "iPhone de Marie",
        createdAt: made.createdAt,
        expiresAt: null,
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain(made.secret);

    await api.revoke(accountId, made.id);
    expect(await api.list(accountId)).toEqual([]);
    expect(stalwart.appPasswordAccepted(accountId, made.secret)).toBe(false);
  });

  it("refuses another user's devices with a 403", async () => {
    await expect(api.list(`acc-${OTHER}`)).rejects.toMatchObject({
      status: 403,
    });
    await expect(api.create(`acc-${OTHER}`, "x")).rejects.toMatchObject({
      status: 403,
    });
  });
});
