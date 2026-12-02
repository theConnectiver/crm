import {
  createDecipheriv,
  createECDH,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import {
  createPushSender,
  webpush,
  type PushPayload,
  type Transport,
} from "../src/push/sender.ts";
import { makeBareApp, testConfig } from "./helpers.ts";

const b64 = (bytes: Buffer) => bytes.toString("base64url");
const vapidPair = () => {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    VAPID_PUBLIC_KEY: b64(ecdh.getPublicKey()),
    VAPID_PRIVATE_KEY: b64(ecdh.getPrivateKey()),
    VAPID_SUBJECT: "mailto:ops@example.test",
  };
};
const vapid = vapidPair();

const payload: PushPayload = {
  title: "COSMO CRM",
  body: "Hello",
  url: "/",
  tag: "t",
};

type Call = {
  endpoint: string;
  body: string;
  options: Record<string, unknown>;
};

function sample(statuses: (number | "ok")[] | ((c: Call) => number | "ok")) {
  const calls: Call[] = [];
  const transport: Transport = async (sub, body, options) => {
    const call = { endpoint: sub.endpoint, body, options: { ...options } };
    calls.push(call);
    const next =
      typeof statuses === "function"
        ? statuses(call)
        : (statuses.shift() ?? "ok");
    if (next === "ok") return { statusCode: 201 };
    throw Object.assign(new Error("push failed"), { statusCode: next });
  };
  return { calls, transport };
}

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup(opts: { enabled?: boolean; transport?: Transport } = {}) {
  const { enabled = true, transport } = opts;
  const { app, db, config } = await makeBareApp(
    enabled ? vapid : {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    { pushTransport: transport },
  );
  current = { app, db };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      } as Record<string, string>,
    };
  };
  const addSub = (userId: number, endpoint: string) => {
    const id = `sub-${endpoint}`;
    db.prepare(
      `insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
       values (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z')`,
    ).run(id, userId, endpoint, b64(randomBytes(65)), b64(randomBytes(16)));
    return id;
  };
  const row = (id: string) =>
    db.prepare("select * from push_subscriptions where id = ?").get(id) as
      { last_success_at: string | null; failure_count: number } | undefined;
  await app.ready();
  const sender = (t: Transport) =>
    createPushSender({
      db,
      config,
      now: () => 1_700_000_000_000,
      transport: t,
    });
  return { app, db, config, user, addSub, row, sender };
}

describe("push sender", () => {
  it("records last_success_at and resets failures on a 201", async () => {
    const { calls, transport } = sample(["ok"]);
    const { db, user, addSub, row, sender } = await setup();
    const u = user("a");
    const id = addSub(u.id, "https://web.push.apple.com/a");
    db.prepare("update push_subscriptions set failure_count = 3").run();

    const result = await sender(transport).sendToUser(u.id, payload, {
      ttl: 900,
      urgency: "high",
      topic: "mail/ new!",
    });

    expect(result).toEqual({ sent: 1, failed: 0 });
    expect(row(id)).toMatchObject({
      last_success_at: "2023-11-14T22:13:20.000Z",
      failure_count: 0,
    });
    expect(calls[0]?.options).toMatchObject({
      TTL: 900,
      urgency: "high",
      topic: "mailnew",
      timeout: 10_000,
    });
    expect(calls[0]?.options).not.toHaveProperty("proxy");
  });

  it.each([404, 410])("deletes the subscription on a %i", async (status) => {
    const { transport } = sample([status]);
    const { user, addSub, row, sender } = await setup();
    const u = user("a");
    const id = addSub(u.id, "https://web.push.apple.com/a");

    const result = await sender(transport).sendToUser(u.id, payload);

    expect(result).toEqual({ sent: 0, failed: 1 });
    expect(row(id)).toBeUndefined();
  });

  it("counts other failures and deletes the subscription at the fifth", async () => {
    const { transport } = sample(() => 500);
    const { user, addSub, row, sender } = await setup();
    const u = user("a");
    const id = addSub(u.id, "https://web.push.apple.com/a");
    const s = sender(transport);

    for (let i = 1; i <= 4; i++) {
      await s.sendToUser(u.id, payload);
      expect(row(id)?.failure_count).toBe(i);
    }
    await s.sendToUser(u.id, payload);

    expect(row(id)).toBeUndefined();
  });

  it("never calls the network for a blocked host and deletes the row", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { user, addSub, row, sender } = await setup();
    const u = user("a");
    const evil = addSub(u.id, "https://x.push.apple.com.evil.com/a");
    const http = addSub(u.id, "http://web.push.apple.com/b");

    const result = await sender(transport).sendToUser(u.id, payload);

    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(calls).toHaveLength(0);
    expect(row(evil)).toBeUndefined();
    expect(row(http)).toBeUndefined();
  });

  it("skips a disabled user", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { db, user, addSub, row, sender } = await setup();
    const u = user("a");
    const id = addSub(u.id, "https://web.push.apple.com/a");
    db.prepare("update users set disabled_at = 1 where id = ?").run(u.id);

    const result = await sender(transport).sendToUser(u.id, payload);

    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(calls).toHaveLength(0);
    expect(row(id)).toBeDefined();
  });

  it("rejects a payload over 1024 bytes without sending", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { user, addSub, sender } = await setup();
    const u = user("a");
    addSub(u.id, "https://web.push.apple.com/a");

    await expect(
      sender(transport).sendToUser(u.id, {
        ...payload,
        body: "x".repeat(1100),
      }),
    ).rejects.toThrow(/1024/);
    expect(calls).toHaveLength(0);
  });

  it("is a no-op returning sent 0 when push is disabled", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { db, user, addSub } = await setup({ enabled: false });
    const u = user("a");
    addSub(u.id, "https://web.push.apple.com/a");
    const sender = createPushSender({
      db,
      config: testConfig({}),
      now: Date.now,
      transport,
    });

    const result = await sender.sendToUser(u.id, payload);

    expect(result).toEqual({ sent: 0, failed: 0 });
    expect(calls).toHaveLength(0);
  });

  it("caps a user at 60 sends per hour", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { user, addSub, sender } = await setup();
    const u = user("a");
    addSub(u.id, "https://web.push.apple.com/a");
    const s = sender(transport);

    for (let i = 0; i < 65; i++) await s.sendToUser(u.id, payload);

    expect(calls).toHaveLength(60);
  });

  it("runs at most 4 sends at once", async () => {
    let active = 0;
    let peak = 0;
    const transport: Transport = async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return { statusCode: 201 };
    };
    const { user, addSub, sender } = await setup();
    const u = user("a");
    for (let i = 0; i < 10; i++)
      addSub(u.id, `https://web.push.apple.com/d${i}`);

    const result = await sender(transport).sendToUser(u.id, payload);

    expect(result.sent).toBe(10);
    expect(peak).toBe(4);
  });
});

/** RFC 8291 aes128gcm decryption with the subscription's private key. */
function decrypt(
  body: Buffer,
  uaPrivate: Buffer,
  uaPublic: Buffer,
  authSecret: Buffer,
): string {
  const salt = body.subarray(0, 16);
  const idLen = body[20] as number;
  const asPublic = body.subarray(21, 21 + idLen);
  const cipherText = body.subarray(21 + idLen);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(uaPrivate);
  const secret = ecdh.computeSecret(asPublic);
  const ikm = Buffer.from(
    hkdfSync(
      "sha256",
      secret,
      authSecret,
      Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]),
      32,
    ),
  );
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, "Content-Encoding: aes128gcm\0", 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, "Content-Encoding: nonce\0", 12),
  );
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(cipherText.subarray(cipherText.length - 16));
  const plain = Buffer.concat([
    decipher.update(cipherText.subarray(0, cipherText.length - 16)),
    decipher.final(),
  ]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

describe("push request encryption (real web-push)", () => {
  it("produces an aes128gcm body only the subscription can decrypt, with 4 fields", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const authSecret = randomBytes(16);
    const keys = vapidPair();
    const config = testConfig(keys);
    const details = webpush.generateRequestDetails(
      {
        endpoint: "https://web.push.apple.com/abc",
        keys: { p256dh: b64(ua.getPublicKey()), auth: b64(authSecret) },
      },
      JSON.stringify(payload),
      {
        vapidDetails: {
          subject: config.push!.subject,
          publicKey: config.push!.publicKey,
          privateKey: config.push!.privateKey,
        },
        TTL: 60,
      },
    );

    const plain = decrypt(
      details.body as Buffer,
      ua.getPrivateKey(),
      ua.getPublicKey(),
      authSecret,
    );

    expect(details.headers["Content-Encoding"]).toBe("aes128gcm");
    expect(details.body?.toString("utf8")).not.toContain("COSMO");
    expect(Object.keys(JSON.parse(plain) as object).sort()).toEqual([
      "body",
      "tag",
      "title",
      "url",
    ]);
    expect(JSON.parse(plain)).toEqual(payload);
  });
});

describe("POST /api/push/test", () => {
  it("reaches only the caller's devices and returns sent/failed", async () => {
    const { calls, transport } = sample(() => "ok" as const);
    const { app, user, addSub } = await setup({ transport });
    const a = user("a");
    const b = user("b");
    addSub(a.id, "https://web.push.apple.com/a1");
    addSub(a.id, "https://web.push.apple.com/a2");
    addSub(b.id, "https://web.push.apple.com/b1");

    const res = await app.inject({
      method: "POST",
      url: "/api/push/test",
      headers: a.headers,
      payload: {},
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ sent: 2, failed: 0 });
    expect(calls.map((c) => c.endpoint).sort()).toEqual([
      "https://web.push.apple.com/a1",
      "https://web.push.apple.com/a2",
    ]);
    expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({
      title: "COSMO CRM",
      body: "Notifications activées sur cet appareil.",
      url: "/",
      tag: "test",
    });
  });

  it("answers 429 on the sixth call within an hour", async () => {
    const { transport } = sample(() => "ok" as const);
    const { app, user } = await setup({ transport });
    const a = user("a");
    const call = () =>
      app.inject({
        method: "POST",
        url: "/api/push/test",
        headers: a.headers,
        payload: {},
      });

    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call()).statusCode);

    expect(codes).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it("answers 404 when push is disabled", async () => {
    const { app, user } = await setup({ enabled: false });
    const a = user("a");

    const res = await app.inject({
      method: "POST",
      url: "/api/push/test",
      headers: a.headers,
      payload: {},
    });

    expect(res.statusCode).toBe(404);
  });
});
