import { createServer } from "node:net";
import type { LookupAddress } from "node:dns";
import { describe, expect, it } from "vitest";
import { createPushSender } from "../src/push/sender.ts";
import {
  createPinnedAgent,
  createPinnedLookup,
  isPublicAddress,
  type Resolver,
} from "../src/push/pinnedAgent.ts";
import { makeBareApp } from "./helpers.ts";

const answer =
  (...addresses: string[]): Resolver =>
  async () =>
    addresses.map((address): LookupAddress => ({
      address,
      family: address.includes(":") ? 6 : 4,
    }));

const run = (resolver: Resolver, options: { all?: boolean } = {}) =>
  new Promise<{ err: NodeJS.ErrnoException | null; result: unknown }>(
    (resolve) =>
      createPinnedLookup(resolver)("fcm.googleapis.com", options, (err, a) =>
        resolve({ err, result: a }),
      ),
  );

const REFUSED = [
  "127.0.0.1",
  "10.0.0.1",
  "169.254.169.254",
  "172.16.5.5",
  "192.168.1.1",
  "100.64.0.1",
  "0.0.0.0",
  "224.0.0.1",
  "::1",
  "::",
  "fd00::1",
  "fe80::1",
  "ff02::1",
  "::ffff:127.0.0.1",
  "::ffff:10.0.0.1",
  "::ffff:7f00:1",
  "2002:0a00:0001::",
  "2002:a9fe:a9fe::",
  "2001:0:4136:e378:8000:63bf:3fff:fdd2",
  "64:ff9b::7f00:1",
  "::7f00:1",
];

describe("push address pin", () => {
  it.each(REFUSED)("refuses a host resolving to %s", async (ip) => {
    const { err, result } = await run(answer(ip));
    expect(err?.code).toBe("EPUSHBLOCKED");
    expect(result).toBeUndefined();
  });

  it("refuses when any one of several answers is private", async () => {
    const { err } = await run(answer("142.250.74.10", "127.0.0.1"), {
      all: true,
    });
    expect(err?.code).toBe("EPUSHBLOCKED");
  });

  it("hands the checked public address back to the socket", async () => {
    const single = await run(answer("142.250.74.10"));
    expect(single.err).toBeNull();
    expect(single.result).toBe("142.250.74.10");
    const many = await run(answer("142.250.74.10", "2a00:1450::1"), {
      all: true,
    });
    expect(many.result).toEqual([
      { address: "142.250.74.10", family: 4 },
      { address: "2a00:1450::1", family: 6 },
    ]);
  });

  it("accepts public addresses and rejects non-IP text", () => {
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("2606:4700::1111")).toBe(true);
    expect(isPublicAddress("::ffff:8.8.8.8")).toBe(true);
    expect(isPublicAddress("not-an-ip")).toBe(false);
  });

  it("opens no socket when the host resolves to a private address", async () => {
    let connections = 0;
    const server = createServer(() => {
      connections += 1;
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;
    try {
      const agent = createPinnedAgent(answer("127.0.0.1"));
      const { request } = await import("node:https");
      const failure = await new Promise<NodeJS.ErrnoException>((resolve) => {
        const req = request({ hostname: "fcm.googleapis.com", port, agent });
        req.on("error", resolve);
        req.end();
      });
      expect(failure.code).toBe("EPUSHBLOCKED");
      expect(connections).toBe(0);
    } finally {
      server.close();
    }
  });

  it("sender drops the send as failed when the host resolves privately", async () => {
    const { app, db, config } = await makeBareApp({
      VAPID_PUBLIC_KEY:
        "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U",
      VAPID_PRIVATE_KEY: "UUxI4O8-FbRouAevSmBQ6o18hgE4nSG3qwvJTfKc-ls",
      VAPID_SUBJECT: "mailto:ops@example.test",
    });
    try {
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values ('a', 'a@example.test', 'user', 0)",
      ).run();
      const sender = createPushSender({
        db,
        config,
        now: () => 0,
        resolver: answer("169.254.169.254"),
      });
      const outcome = await sender.sendToSubscription(
        {
          id: "s1",
          user_id: 1,
          endpoint: "https://fcm.googleapis.com/fcm/send/abc",
          p256dh:
            "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg",
        },
        { title: "t", body: "b", url: "/", tag: "x" },
      );
      expect(outcome).toBe("failed");
    } finally {
      await app.close();
      db.close();
    }
  });
});
