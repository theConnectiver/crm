import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpAuthProvider } from "./authProvider";
import { startTestServer } from "./testServer.node";

let server: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => {
  server = await startTestServer();
});
afterAll(() => server.close());

describe("HTTP auth provider against the session routes", () => {
  it("sends an anonymous visitor back to the login page", async () => {
    const auth = createHttpAuthProvider({
      baseUrl: server.baseUrl,
      fetchImpl: server.fetchImpl,
    });
    await expect(auth.checkAuth({})).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("accepts a live session, then logout ends it on the server", async () => {
    const auth = createHttpAuthProvider({
      baseUrl: server.baseUrl,
      fetchImpl: server.fetchImpl,
    });
    server.logIn();
    await expect(auth.checkAuth({})).resolves.toBeUndefined();
    await expect(auth.getIdentity!()).resolves.toMatchObject({
      id: "admin@cosmohpi.com",
    });

    await auth.logout({});

    expect(server.hasCookie()).toBe(false);
    await expect(auth.checkAuth({})).rejects.toMatchObject({
      redirectTo: "/login",
    });
  });

  it("treats a logout without a session (401) as already logged out", async () => {
    const auth = createHttpAuthProvider({
      baseUrl: server.baseUrl,
      fetchImpl: server.fetchImpl,
    });
    expect(server.hasCookie()).toBe(false);

    await expect(auth.logout({})).resolves.toBe("/login");
  });
});

describe("HTTP auth provider canAccess", () => {
  const providerFor = (readable?: string[]) =>
    createHttpAuthProvider({
      baseUrl: "http://crm.test",
      fetchImpl: async () =>
        new Response(JSON.stringify({ email: "bob@example.test", readable }), {
          headers: { "content-type": "application/json" },
        }),
    });

  it("refuses list and show on an entity the session cannot read", async () => {
    const auth = providerFor(["contacts"]);
    await expect(
      auth.canAccess!({ resource: "deals", action: "list" }),
    ).resolves.toBe(false);
    await expect(
      auth.canAccess!({ resource: "deals", action: "show" }),
    ).resolves.toBe(false);
  });

  it("allows list on a readable entity", async () => {
    const auth = providerFor(["contacts"]);
    await expect(
      auth.canAccess!({ resource: "contacts", action: "list" }),
    ).resolves.toBe(true);
  });

  it("allows the activity feed when every entity it mixes is readable", async () => {
    const auth = providerFor([
      "contacts",
      "companies",
      "deals",
      "contact_notes",
      "deal_notes",
    ]);
    await expect(
      auth.canAccess!({ resource: "activity_log", action: "list" }),
    ).resolves.toBe(true);
  });

  it("refuses the activity feed to a role missing one of its entities", async () => {
    const auth = providerFor(["contacts", "companies", "deals"]);
    await expect(
      auth.canAccess!({ resource: "activity_log", action: "list" }),
    ).resolves.toBe(false);
  });

  it("refuses the activity feed to a role with no read grant", async () => {
    const auth = providerFor([]);
    await expect(
      auth.canAccess!({ resource: "activity_log", action: "list" }),
    ).resolves.toBe(false);
  });
});
