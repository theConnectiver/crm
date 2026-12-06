import { afterEach, describe, expect, it } from "vitest";
import { makeTestActor } from "./actor-factory.ts";
import {
  initStalwartAdmin,
  JmapSetError,
  StalwartAdminConfigError,
  StalwartAdminKeyRefusedError,
  StalwartAdminNotConfiguredError,
  stalwartAs,
  toAdminErrorEnvelope,
  type AdminSettings,
} from "../src/stalwart/admin/index.ts";
import { createAdminTransport } from "../src/stalwart/admin/client.ts";
import { AdminKey } from "../src/stalwart/admin/key.ts";
import { JmapHttpError } from "../src/stalwart/errors.ts";
import {
  startFakeAdminServer,
  type FakeAdminServer,
} from "./fixtures/stalwart-admin-server.ts";
import {
  accountFixture,
  domainFixture,
  queuedMessageFixture,
} from "./fixtures/stalwart-admin/objects.ts";

const actor = makeTestActor();

let server: FakeAdminServer | undefined;
afterEach(async () => {
  initStalwartAdmin(undefined);
  await server?.close();
  server = undefined;
});

async function setup(
  serverOptions: Parameters<typeof startFakeAdminServer>[0] = {},
  keyOverride?: string,
) {
  server = await startFakeAdminServer(serverOptions);
  const settings: AdminSettings = {
    internalUrl: server.origin,
    key: new AdminKey(keyOverride ?? server.key),
    allowedPublicHosts: [],
  };
  const logs: string[] = [];
  initStalwartAdmin(settings, {
    logger: { warn: (f, m) => void logs.push(`${m} ${JSON.stringify(f)}`) },
  });
  return { server, settings, logs };
}

describe("administration client: fixture objects", () => {
  it("reads a Domain by id and as a list", async () => {
    await setup();
    const admin = stalwartAs(actor);

    const one = await admin.get("x:Domain", ["b"]);
    const all = await admin.get("x:Domain", null);

    expect(one.list).toEqual([domainFixture]);
    expect(one.notFound).toEqual([]);
    expect(all.list.map((d) => d.name)).toEqual(["cosmohpi.com"]);
  });

  it("reads an Account and narrows the union on its type", async () => {
    await setup();

    const { list } = await stalwartAs(actor).get("x:Account", ["d"]);

    const account = list[0]!;
    expect(account).toEqual(accountFixture);
    if (account["@type"] === "User") {
      expect(account.emailAddress).toBe("alice@cosmohpi.com");
    }
  });

  it("reads a QueuedMessage with its recipients, and a partial read keeps the id", async () => {
    await setup();
    const admin = stalwartAs(actor);

    const full = await admin.get("x:QueuedMessage", ["q1"]);
    const partial = await admin.get("x:QueuedMessage", ["q1"], {
      properties: ["size"],
    });

    expect(full.list[0]).toEqual(queuedMessageFixture);
    expect(partial.list).toEqual([{ id: "q1", size: 2048 }]);
  });

  it("queries ids and reports an unknown id as notFound", async () => {
    await setup();
    const admin = stalwartAs(actor);

    const query = await admin.query("x:QueuedMessage");
    const missing = await admin.get("x:Domain", ["zz"]);

    expect(query.ids).toEqual(["q1"]);
    expect(query.total).toBe(1);
    expect(missing.list).toEqual([]);
    expect(missing.notFound).toEqual(["zz"]);
  });

  it("creates and destroys a Domain, and throws a typed error on a rejected create", async () => {
    const { server } = await setup();
    const admin = stalwartAs(actor);

    const created = await admin.set("x:Domain", {
      create: { a: { name: "new.example" } },
    });
    const id = (created.created.a as { id: string }).id;
    const destroyed = await admin.set("x:Domain", { destroy: [id] });
    const rejected = admin.set("x:Domain", {
      create: { b: { name: "invalid" } },
    });

    expect(id).toMatch(/^n\d+$/);
    expect(destroyed.destroyed).toEqual([id]);
    await expect(rejected).rejects.toBeInstanceOf(JmapSetError);
    await expect(rejected).rejects.toMatchObject({
      failures: [{ id: "b", kind: "validation", properties: ["name"] }],
    });
    const body = server.requests.find((r) => r.method === "POST")!.body as {
      using: string[];
    };
    expect(body.using).toEqual([
      "urn:ietf:params:jmap:core",
      "urn:stalwart:jmap",
    ]);
  });

  it("sends the account id only when the caller gives one", async () => {
    const { server } = await setup();
    const admin = stalwartAs(actor);

    await admin.get("x:Domain", null);
    await admin.get("x:Domain", null, { accountId: "acc-9" });

    const calls = server.requests
      .filter((r) => r.method === "POST")
      .map(
        (r) =>
          (r.body as { methodCalls: [string, Record<string, unknown>][] })
            .methodCalls[0]![1],
      );
    expect(calls[0]).not.toHaveProperty("accountId");
    expect(calls[1]).toMatchObject({ accountId: "acc-9" });
  });

  it("talks to the configured internal address, not the apiUrl in the session", async () => {
    const { server } = await setup();

    await stalwartAs(actor).get("x:Domain", null);

    expect(server.requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      "GET /jmap/session",
      "POST /jmap",
    ]);
  });
});

describe("administration client: failures", () => {
  it("does not retry a 401, types it, and stops every later call", async () => {
    const { server, logs } = await setup({}, "a-different-key-0123456789");
    const admin = stalwartAs(actor);

    const first = await admin.get("x:Domain", null).catch((e: unknown) => e);
    const second = await admin.get("x:Domain", null).catch((e: unknown) => e);
    const third = await admin.query("x:Domain").catch((e: unknown) => e);

    expect(first).toMatchObject({ name: "JmapAuthError", status: 401 });
    expect(second).toBeInstanceOf(StalwartAdminKeyRefusedError);
    expect(third).toBeInstanceOf(StalwartAdminKeyRefusedError);
    // One failed authentication, then silence: every extra one counts toward the ban.
    expect(server.authFailures).toBe(1);
    expect(server.requests).toHaveLength(1);
    expect(logs.filter((l) => l.includes("refused"))).toHaveLength(1);
  });

  it("retries a 503 on a read but never a create", async () => {
    const { server } = await setup();
    const admin = stalwartAs(actor);
    await admin.get("x:Domain", null);
    server.requests.length = 0;

    server.fail(503);
    const read = await admin.get("x:Domain", null);
    const readCalls = server.requests.length;
    server.requests.length = 0;
    server.fail(503);
    const create = admin
      .set("x:Domain", { create: { a: { name: "new.example" } } })
      .catch((e: unknown) => e);

    expect(read.list).toHaveLength(1);
    expect(readCalls).toBe(2);
    expect(await create).toBeInstanceOf(JmapHttpError);
    expect(server.requests).toHaveLength(1);
  });

  it("refuses a public host name unless the configuration allows it", () => {
    const key = new AdminKey("k".repeat(24));
    const make = (internalUrl: string, allowedPublicHosts: string[] = []) =>
      createAdminTransport({
        settings: { internalUrl, key, allowedPublicHosts },
      });

    expect(() => make("https://mail.cosmohpi.com")).toThrow(
      StalwartAdminConfigError,
    );
    expect(() => make("https://mail.cosmohpi.com")).toThrow(
      /STALWART_INTERNAL_ALLOW_PUBLIC_HOSTS/,
    );
    expect(() => make("http://93.184.216.34:8080")).toThrow(
      StalwartAdminConfigError,
    );
    expect(() =>
      make("https://mail.cosmohpi.com", ["mail.cosmohpi.com"]),
    ).not.toThrow();
    for (const internal of [
      "http://172.30.251.10:8080",
      "http://10.0.0.5",
      "http://192.168.1.2",
      "http://127.0.0.1:8080",
      "http://stalwart:8080",
      "http://localhost:8080",
      "http://stalwart.internal",
    ]) {
      expect(() => make(internal), internal).not.toThrow();
    }
  });

  it("refuses disguised public hosts: case, trailing dot, numeric IPs, mapped IPv6, userinfo and fragment tricks", () => {
    const key = new AdminKey("k".repeat(24));
    const make = (internalUrl: string) =>
      createAdminTransport({
        settings: { internalUrl, key, allowedPublicHosts: [] },
      });

    for (const url of [
      "https://MAIL.COSMOHPI.COM",
      "https://mail.x.com.",
      "http://1572395042", // decimal form of 93.184.216.34
      "http://0x5db8d822", // hexadecimal form of the same address
      "http://[::ffff:93.184.216.34]",
      "http://[::ffff:5db8:d822]",
      "http://user@mail.x.com",
      "http://10.0.0.1@evil.com",
      "http://evil.com#@10.0.0.1",
    ]) {
      expect(() => make(url), url).toThrow(StalwartAdminConfigError);
    }
  });

  it("refuses to start without an Actor made by the guard, or without configuration", async () => {
    initStalwartAdmin(undefined);
    expect(() => stalwartAs(actor)).toThrow(StalwartAdminNotConfiguredError);

    await setup();
    const forged = {
      subject: "x",
      role: "super-admin",
    } as unknown as Parameters<typeof stalwartAs>[0];
    expect(() => stalwartAs(forged)).toThrow(/authorization guard/);
  });
});

describe("bounded administration clients", () => {
  it("reuses one client per policy and keeps different policies apart", async () => {
    await setup();
    const policyA = { timeoutMs: 1000, maxRetries: 0 };
    const policyB = { timeoutMs: 2000, maxRetries: 1 };

    const a = stalwartAs(actor, policyA);
    const b = stalwartAs(actor, policyB);

    expect(a).not.toBe(b);
    expect(stalwartAs(actor, policyA)).toBe(a);
    expect(stalwartAs(actor, policyB)).toBe(b);
  });

  it("sends the new key after the configuration is replaced", async () => {
    const { server: fake } = await setup();
    const policy = { timeoutMs: 1000, maxRetries: 0 };
    await stalwartAs(actor, policy).get("x:Domain", null);
    expect(fake.authFailures).toBe(0);

    initStalwartAdmin({
      internalUrl: fake.origin,
      key: new AdminKey("a-different-key-0123456789"),
      allowedPublicHosts: [],
    });
    const error = await stalwartAs(actor, policy)
      .get("x:Domain", null)
      .catch((e: unknown) => e);

    expect(toAdminErrorEnvelope(error).error.code).toBe("key_refused");
    expect(fake.authFailures).toBe(1);
  });
});

describe("administration error envelope", () => {
  it("maps typed errors to a code, an HTTP status and a safe message", async () => {
    await setup({}, "a-different-key-0123456789");
    const admin = stalwartAs(actor);
    const auth = toAdminErrorEnvelope(
      await admin.get("x:Domain", null).catch((e: unknown) => e),
    );
    const latched = toAdminErrorEnvelope(
      await admin.get("x:Domain", null).catch((e: unknown) => e),
    );

    expect(auth.error).toMatchObject({ code: "key_refused", httpStatus: 503 });
    expect(latched.error.code).toBe("key_refused");
    // HTTP clients get a generic message, never the detail kept in the logs.
    expect(auth.error.message).toBe("Mail server unavailable");
    expect(latched.error.message).toBe("Mail server unavailable");
    expect(
      toAdminErrorEnvelope(
        new JmapSetError([
          {
            id: "a",
            type: "invalidProperties",
            kind: "validation",
            properties: ["name"],
          },
        ]),
      ).error,
    ).toMatchObject({
      code: "set_rejected",
      httpStatus: 422,
      failures: [{ id: "a", properties: ["name"] }],
    });
    expect(toAdminErrorEnvelope(new Error("secret detail")).error).toEqual({
      code: "unknown",
      message: "Unexpected error",
      httpStatus: 500,
    });
  });
});
