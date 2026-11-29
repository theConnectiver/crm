import { afterEach, describe, expect, it } from "vitest";
import { createEgressFetch, EgressBlockedError } from "../src/net/egress.ts";
import {
  createStalwartClient,
  JmapClient,
  throwOnSetFailures,
  type JmapClientOptions,
} from "../src/stalwart/client.ts";
import {
  JmapAuthError,
  JmapCannotCalculateChangesError,
  JmapHttpError,
  JmapMethodError,
  JmapProtocolError,
  JmapSetError,
  JmapTimeoutError,
} from "../src/stalwart/errors.ts";
import {
  startFakeJmapServer,
  type FakeJmapServer,
} from "./fixtures/jmap-server.ts";
import { testConfig } from "./helpers.ts";

let server: FakeJmapServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup(
  serverOptions: Parameters<typeof startFakeJmapServer>[0] = {},
  clientOptions: Partial<JmapClientOptions> = {},
) {
  server = await startFakeJmapServer(serverOptions);
  const delays: number[] = [];
  const logs: string[] = [];
  const client = new JmapClient({
    baseUrl: server.origin,
    token: server.token,
    fetchImpl: createEgressFetch({ allowedHosts: [server.host] }),
    sleep: async (ms) => void delays.push(ms),
    random: () => 1,
    logger: { warn: (f, m) => void logs.push(`${m} ${JSON.stringify(f)}`) },
    ...clientOptions,
  });
  return { server, client, delays, logs };
}

const card = (n: number) => ({
  "@type": "Card",
  name: { full: `Person ${n}` },
});

describe("JMAP session", () => {
  it("follows the .well-known redirect and reads account and capabilities", async () => {
    const { client } = await setup();
    const session = await client.getSession();
    expect(session.accountId).toBe("g");
    expect(Object.keys(session.capabilities)).toEqual(
      expect.arrayContaining([
        "urn:ietf:params:jmap:core",
        "urn:ietf:params:jmap:contacts",
      ]),
    );
  });

  it("falls back to /jmap/session when .well-known is missing", async () => {
    const { client, server } = await setup({ noWellKnown: true });
    await client.getSession();
    expect(server.requests.map((r) => r.url)).toEqual([
      "/.well-known/jmap",
      "/jmap/session",
    ]);
  });

  it("refuses a server without the contacts capability", async () => {
    const { client } = await setup({ noContactsCapability: true });
    await expect(client.getSession()).rejects.toThrow(JmapProtocolError);
  });

  it("never sends the token to an apiUrl on another origin", async () => {
    const { client, server } = await setup({
      apiUrl: "https://evil.example/jmap/api",
    });
    await expect(client.getSession()).rejects.toThrow(/another origin/);
    expect(server.apiCalls()).toHaveLength(0);
  });

  it("sends every request through the egress guard", async () => {
    const { server } = await setup();
    const client = new JmapClient({
      baseUrl: server.origin,
      token: server.token,
      fetchImpl: createEgressFetch({ allowedHosts: ["mail.cosmohpi.com"] }),
    });
    await expect(client.getSession()).rejects.toBeInstanceOf(
      EgressBlockedError,
    );
    expect(server.requests).toHaveLength(0);
  });

  it("is built from config and refuses to start without a token", async () => {
    const config = testConfig();
    expect(() => createStalwartClient({ config, fetchImpl: fetch })).toThrow(
      /STALWART_SERVICE_TOKEN/,
    );
  });
});

describe("ContactCard/query and /get", () => {
  it("reads every id across pages, even when the server caps the page size", async () => {
    const { client, server } = await setup({ maxQueryLimit: 7 });
    const ids = Array.from({ length: 25 }, (_, i) => server.seed(card(i)));
    const result = await client.queryAllContactIds({ pageSize: 10 });
    expect(result.ids).toEqual(ids);
    expect(result.total).toBe(25);
    expect(result.queryState).toBe(server.state);
    expect(server.apiCalls("ContactCard/query")).toHaveLength(4);
  });

  it("filters by address book", async () => {
    const { client, server } = await setup();
    const a = server.seed(card(1), "ab1");
    server.seed(card(2), "ab2");
    const result = await client.queryAllContactIds({
      filter: { inAddressBook: "ab1" },
    });
    expect(result.ids).toEqual([a]);
  });

  it("gets cards in chunks that respect maxObjectsInGet and reports unknown ids", async () => {
    const { client, server } = await setup({ maxObjectsInGet: 4 });
    const ids = Array.from({ length: 10 }, (_, i) => server.seed(card(i)));
    const result = await client.getContacts([...ids, "missing"]);
    expect(result.list.map((c) => c.id)).toEqual(ids);
    expect(result.notFound).toEqual(["missing"]);
    expect(server.apiCalls("ContactCard/get")).toHaveLength(3);
  });

  it("reads address books", async () => {
    const { client } = await setup();
    const all = await client.getAddressBooks();
    expect(all.list.map((b) => b.id)).toEqual(["ab1", "ab2"]);
    const one = await client.getAddressBooks(["ab2", "nope"]);
    expect(one.list.map((b) => b.name)).toEqual(["Clients"]);
    expect(one.notFound).toEqual(["nope"]);
  });
});

describe("ContactCard/changes", () => {
  it("reports hasMoreChanges and the merged result follows it to the end", async () => {
    const { client, server } = await setup();
    const since = server.state;
    const a = server.seed(card(1));
    const b = server.seed(card(2));
    const c = server.seed(card(3));
    await client.setContacts({
      update: { [a]: { "name/full": "Renamed" } },
      destroy: [c],
    });

    const first = await client.contactChanges(since, { maxChanges: 2 });
    expect(first.hasMoreChanges).toBe(true);
    expect(first.created).toEqual([a, b]);
    expect(first.newState).not.toBe(server.state);

    const merged = await client.collectContactChanges(since, { maxChanges: 2 });
    expect(merged.hasMoreChanges).toBe(false);
    expect(merged.newState).toBe(server.state);
    // c was created then destroyed in the window: it must not appear at all.
    expect(merged.created.sort()).toEqual([a, b].sort());
    expect(merged.updated).toEqual([]);
    expect(merged.destroyed).toEqual([]);
  });

  it("reports an update and a destroy of cards known before the window", async () => {
    const { client, server } = await setup();
    const a = server.seed(card(1));
    const b = server.seed(card(2));
    const since = server.state;
    await client.setContacts({
      update: { [a]: { "name/full": "X" } },
      destroy: [b],
    });
    const merged = await client.collectContactChanges(since, { maxChanges: 1 });
    expect(merged).toMatchObject({ created: [], updated: [a], destroyed: [b] });
  });

  it("throws a typed error when changes cannot be calculated", async () => {
    const { client, server } = await setup();
    const old = server.state;
    server.seed(card(1));
    server.expireChanges();
    await expect(client.contactChanges(old)).rejects.toBeInstanceOf(
      JmapCannotCalculateChangesError,
    );
    await expect(client.contactChanges("garbage")).rejects.toBeInstanceOf(
      JmapCannotCalculateChangesError,
    );
  });
});

describe("ContactCard/set", () => {
  it("creates, updates and destroys, returning server-set properties", async () => {
    const { client, server } = await setup();
    const existing = server.seed(card(1));
    const gone = server.seed(card(2));
    const result = await client.setContacts({
      create: { k1: { ...card(3), addressBookIds: { ab1: true } } },
      update: { [existing]: { "name/full": "Changed" } },
      destroy: [gone],
    });
    expect(result.created.k1).toMatchObject({ id: expect.any(String) });
    expect(result.destroyed).toEqual([gone]);
    expect(Object.keys(result.updated)).toEqual([existing]);
    expect((server.card(existing)?.name as { full: string }).full).toBe(
      "Changed",
    );
    expect(server.card(gone)).toBeUndefined();
  });

  it("maps notCreated, notUpdated and notDestroyed to failure kinds", async () => {
    const { client, server } = await setup();
    const result = await client.setContacts({
      create: { bad: { "@type": "Card" } },
      update: { nope: { "name/full": "x" } },
      destroy: ["ghost"],
    });
    expect(result.notCreated.bad).toMatchObject({
      type: "invalidProperties",
      kind: "validation",
      properties: ["addressBookIds"],
    });
    expect(result.notUpdated.nope).toMatchObject({
      type: "notFound",
      kind: "not_found",
    });
    expect(result.notDestroyed.ghost).toMatchObject({ kind: "not_found" });
    expect(server.count()).toBe(0);
    expect(() => throwOnSetFailures(result)).toThrow(JmapSetError);
    try {
      throwOnSetFailures(result);
    } catch (error) {
      expect((error as JmapSetError).failures).toHaveLength(3);
    }
  });

  it("surfaces a stateMismatch method error for a stale ifInState", async () => {
    const { client, server } = await setup();
    const stale = server.state;
    server.seed(card(1));
    const error = await client
      .setContacts({
        ifInState: stale,
        create: { k: { ...card(2), addressBookIds: { ab1: true } } },
      })
      .catch((e) => e);
    expect(error).toBeInstanceOf(JmapMethodError);
    expect(error.type).toBe("stateMismatch");
    expect(server.count()).toBe(1);
  });
});

describe("failures, timeouts and retries", () => {
  it("raises JmapAuthError on 401 and does not retry", async () => {
    const { server } = await setup();
    const bad = new JmapClient({
      baseUrl: server.origin,
      token: "wrong-token",
      fetchImpl: createEgressFetch({ allowedHosts: [server.host] }),
      sleep: async () => {},
    });
    await expect(bad.getSession()).rejects.toBeInstanceOf(JmapAuthError);
    expect(
      server.requests.filter((r) => r.url === "/.well-known/jmap"),
    ).toHaveLength(1);
  });

  it("raises JmapTimeoutError when Stalwart is too slow and does not retry", async () => {
    const { client, server } = await setup({}, { timeoutMs: 80 });
    server.setDelay(400);
    await expect(client.getSession()).rejects.toBeInstanceOf(JmapTimeoutError);
    expect(server.requests).toHaveLength(1);
  });

  it("retries 503 and 429 with growing backoff, honoring Retry-After", async () => {
    const { client, server, delays } = await setup();
    server.failNext(
      { status: 503 },
      { status: 429, headers: { "retry-after": "2" } },
      { status: 502 },
    );
    await client.getSession();
    expect(delays).toHaveLength(3);
    expect(delays[0]).toBe(200);
    expect(delays[1]).toBe(2000);
    expect(delays[2]).toBe(800);
  });

  it("gives up with JmapHttpError after the retry budget", async () => {
    const { client, server, delays } = await setup({}, { maxRetries: 2 });
    server.failNext(
      { status: 500 },
      { status: 500 },
      { status: 500 },
      { status: 500 },
    );
    const error = await client.getSession().catch((e) => e);
    expect(error).toBeInstanceOf(JmapHttpError);
    expect(error.status).toBe(500);
    expect(delays).toHaveLength(2);
    expect(server.requests).toHaveLength(3);
  });

  it("does not retry other 4xx statuses", async () => {
    const { client, server, delays } = await setup();
    server.failNext({ status: 400 });
    await expect(client.getSession()).rejects.toMatchObject({ status: 400 });
    expect(delays).toHaveLength(0);
    expect(server.requests).toHaveLength(1);
  });
});

describe("service token", () => {
  it("is sent as Bearer but never appears in logs, errors or messages", async () => {
    const { client, server, logs } = await setup();
    const seen: unknown[] = [];
    const collect = async (run: () => Promise<unknown>) => {
      try {
        seen.push(await run());
      } catch (error) {
        seen.push(error, String(error), (error as Error).stack);
      }
    };
    server.failNext({ status: 503 });
    await collect(() => client.queryAllContactIds());
    await collect(() => client.contactChanges("garbage"));
    await collect(() =>
      client.setContacts({ ifInState: "old", destroy: ["x"] }),
    );
    server.failNext(
      { status: 500 },
      { status: 500 },
      { status: 500 },
      { status: 500 },
    );
    await collect(() => client.getAddressBooks());

    expect(
      server.requests.every(
        (r) => r.authorization === `Bearer ${server.token}`,
      ),
    ).toBe(true);
    const output = JSON.stringify(seen) + logs.join("\n");
    expect(logs.length).toBeGreaterThan(0);
    expect(output).not.toContain(server.token);
    expect(output).not.toContain(encodeURIComponent(server.token));
    expect(output).not.toContain(JSON.stringify(server.token).slice(1, -1));
    // Not in a request URL either.
    expect(server.requests.some((r) => r.url.includes(server.token))).toBe(
      false,
    );
  });
});
