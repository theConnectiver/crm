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
