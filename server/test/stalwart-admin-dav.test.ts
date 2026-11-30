import { afterEach, describe, expect, it } from "vitest";
import { createAdminTransport } from "../src/stalwart/admin/client.ts";
import { AdminKey } from "../src/stalwart/admin/key.ts";
import {
  JmapProtocolError,
  StalwartAdminKeyRefusedError,
} from "../src/stalwart/admin/index.ts";
import { EgressBlockedError } from "../src/net/egress.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";

let server: FakeCalendarServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function transport(
  options: { key?: string; fetchImpl?: typeof fetch } = {},
) {
  server = await startFakeCalendarServer();
  return createAdminTransport({
    settings: {
      internalUrl: server.origin,
      key: new AdminKey(options.key ?? server.key),
      allowedPublicHosts: [],
    },
    fetchImpl: options.fetchImpl,
    maxRetries: 0,
  });
}

describe("administration client: CalDAV requests", () => {
  it("sends the key as Bearer on a calendar path and returns status and text", async () => {
    const admin = await transport();

    const res = await admin.dav({
      method: "PROPFIND",
      path: "/dav/cal/a%40example.test/",
      headers: { depth: "1" },
    });

    expect(res.status).toBe(207);
    expect(res.text).toContain("/dav/cal/a%40example.test/default/");
  });

  it("refuses a path outside /dav/cal/ or one that climbs, without sending anything", async () => {
    const admin = await transport();

    for (const path of [
      "/jmap",
      "/dav/card/a/",
      "/dav/cal/../../jmap",
      "/dav/cal//x",
      "/dav/cal/a b/",
      "/dav/cal/a?x=1",
      "/dav/cal/%2e%2e/x",
      "/dav/cal/%2E%2E/x",
      "/dav/cal/a%2Fb/",
      "/dav/cal/a%2fb/",
      "/dav/cal/a%5Cb/",
      "/dav/cal/a%5cb/",
      "/dav/cal/./x",
      "https://evil.test/dav/cal/a/",
    ]) {
      await expect(
        admin.dav({ method: "GET", path }),
        path,
      ).rejects.toBeInstanceOf(JmapProtocolError);
    }
    expect(server!.requests).toEqual([]);
  });

  it("stops every later call after a 401 and does not retry", async () => {
    const admin = await transport({ key: "wrong-key-value-123456789" });

    await expect(
      admin.dav({ method: "GET", path: "/dav/cal/a%40example.test/" }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      admin.dav({ method: "GET", path: "/dav/cal/a%40example.test/" }),
    ).rejects.toBeInstanceOf(StalwartAdminKeyRefusedError);
    expect(server!.authFailures).toBe(1);
  });

  it("never follows a redirect to another host with the key", async () => {
    const calls: string[] = [];
    const admin = await transport({
      fetchImpl: async (input) => {
        calls.push(String(input instanceof Request ? input.url : input));
        return new Response(null, {
          status: 307,
          headers: { location: "https://evil.test/steal" },
        });
      },
    });

    await expect(
      admin.dav({ method: "GET", path: "/dav/cal/a%40example.test/" }),
    ).rejects.toBeInstanceOf(EgressBlockedError);
    expect(calls).toHaveLength(1);
  });

  it("refuses a declared answer over the bound and cuts a streamed one at the bound", async () => {
    const big = "x".repeat(2 * 1024 * 1024);
    const declared = await transport({
      fetchImpl: async () =>
        new Response("ok", {
          headers: { "content-length": String(big.length) },
        }),
    });
    await expect(
      declared.dav({ method: "GET", path: "/dav/cal/a%40example.test/" }),
    ).rejects.toBeInstanceOf(JmapProtocolError);
    await server!.close();

    let pulled = 0;
    const streamed = await transport({
      fetchImpl: async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              pulled += 64 * 1024;
              controller.enqueue(new Uint8Array(64 * 1024).fill(120));
              if (pulled > 8 * 1024 * 1024) controller.close();
            },
          }),
        ),
    });
    const res = await streamed.dav({
      method: "GET",
      path: "/dav/cal/a%40example.test/",
    });
    expect(res.text.length).toBe(1024 * 1024);
    expect(pulled).toBeLessThan(2 * 1024 * 1024);
  });
});
