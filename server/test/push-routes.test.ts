import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

const b64 = (bytes: Buffer) => bytes.toString("base64url");
const vapid = {
  VAPID_PUBLIC_KEY: b64(Buffer.concat([Buffer.from([4]), randomBytes(64)])),
  VAPID_PRIVATE_KEY: b64(randomBytes(32)),
  VAPID_SUBJECT: "mailto:ops@example.test",
};

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup(enabled = true) {
  const { app, db } = await makeBareApp(enabled ? vapid : {}, {
    requestsPerMinute: 10_000,
    authFailuresPerMinute: 10_000,
  });
  current = { app, db };
  const login = (n: string) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run(`acc-${n}`, email);
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      cookie: `${SESSION_COOKIE}=${token}`,
      "sec-fetch-site": "same-origin",
    } as Record<string, string>;
  };
  const a = login("a");
  const b = login("b");
  await app.ready();
  const send = (
    headers: Record<string, string>,
    method: "GET" | "PUT" | "POST" | "DELETE",
    url: string,
    payload?: unknown,
  ) => app.inject({ method, url, headers, payload: payload as object });
  return { app, db, a, b, send };
}

const sub = (n = 1, label?: string) => ({
  endpoint: `https://web.push.apple.com/device-${n}`,
  keys: {
    p256dh: b64(Buffer.concat([Buffer.from([4]), randomBytes(64)])),
    auth: b64(randomBytes(16)),
  },
  ...(label ? { label } : {}),
});

describe("push subscriptions", () => {
  it("creates, lists (host only, no keys) and deletes the caller's subscription", async () => {
    const { a, send } = await setup();
    const body = sub(1, "My phone");

    const created = await send(a, "POST", "/api/push/subscriptions", body);
    const list = await send(a, "GET", "/api/push/subscriptions");
    const removed = await send(a, "DELETE", "/api/push/subscriptions", {
      endpoint: body.endpoint,
    });
    const after = await send(a, "GET", "/api/push/subscriptions");

    expect(created.statusCode).toBe(204);
    expect(list.json().subscriptions).toEqual([
      expect.objectContaining({
        label: "My phone",
        host: "web.push.apple.com",
      }),
    ]);
    for (const text of [created.body, list.body]) {
      expect(text).not.toContain(body.keys.p256dh);
      expect(text).not.toContain(body.keys.auth);
    }
    expect(list.body).not.toContain("device-1");
    expect(removed.statusCode).toBe(204);
    expect(after.json().subscriptions).toEqual([]);
  });

  it("answers 204 when deleting an endpoint that does not exist", async () => {
    const { a, send } = await setup();
    const res = await send(a, "DELETE", "/api/push/subscriptions", {
      endpoint: "https://web.push.apple.com/none",
    });
    expect(res.statusCode).toBe(204);
  });

  it("keeps user A's subscription invisible and undeletable for user B", async () => {
    const { a, b, send } = await setup();
    const body = sub(1);
    await send(a, "POST", "/api/push/subscriptions", body);

    const bList = await send(b, "GET", "/api/push/subscriptions");
    await send(b, "DELETE", "/api/push/subscriptions", {
      endpoint: body.endpoint,
    });
    const aList = await send(a, "GET", "/api/push/subscriptions");

    expect(bList.json().subscriptions).toEqual([]);
    expect(aList.json().subscriptions).toHaveLength(1);
  });

  it("refuses to re-assign an endpoint held by another user", async () => {
    const { a, b, send, db } = await setup();
    const body = sub(1);
    await send(a, "POST", "/api/push/subscriptions", body);

    const steal = await send(b, "POST", "/api/push/subscriptions", sub(1));

    expect(steal.statusCode).toBe(409);
    const row = db
      .prepare("select p256dh, user_id from push_subscriptions")
      .all() as { p256dh: string; user_id: number }[];
    expect(row).toHaveLength(1);
    expect(row[0]!.p256dh).toBe(body.keys.p256dh);
    expect(
      (await send(b, "GET", "/api/push/subscriptions")).json().subscriptions,
    ).toEqual([]);
  });

  it("updates the keys when the same user subscribes the same endpoint again", async () => {
    const { a, send, db } = await setup();
    await send(a, "POST", "/api/push/subscriptions", sub(1));
    const again = sub(1);

    const res = await send(a, "POST", "/api/push/subscriptions", again);

    expect(res.statusCode).toBe(204);
    const rows = db
      .prepare("select p256dh, auth from push_subscriptions")
      .all() as { p256dh: string; auth: string }[];
    expect(rows).toEqual([
      { p256dh: again.keys.p256dh, auth: again.keys.auth },
    ]);
  });

  it("refuses the 11th subscribe within the hour", async () => {
    const { a, send } = await setup();
    const codes: number[] = [];
    for (let n = 1; n <= 11; n++) {
      codes.push(
        (await send(a, "POST", "/api/push/subscriptions", sub(n))).statusCode,
      );
    }
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(204));
    expect(codes[10]).toBe(429);
  });

  it.each([
    [
      "an endpoint outside the push hosts",
      { ...sub(), endpoint: "https://evil.example/x" },
    ],
    ["an http endpoint", { ...sub(), endpoint: "http://web.push.apple.com/x" }],
    ["a bad p256dh", { ...sub(), keys: { ...sub().keys, p256dh: "AAAA" } }],
    ["a bad auth", { ...sub(), keys: { ...sub().keys, auth: "AAAA" } }],
    ["an unknown field", { ...sub(), extra: 1 }],
  ])("refuses %s with 400", async (_name, body) => {
    const { a, send } = await setup();
    const res = await send(a, "POST", "/api/push/subscriptions", body);
    expect(res.statusCode).toBe(400);
  });

  it("enforces CSRF like the other mutating routes", async () => {
    const { a, send } = await setup();
    const res = await send(
      { ...a, "sec-fetch-site": "cross-site" },
      "POST",
      "/api/push/subscriptions",
      sub(1),
    );
    expect(res.statusCode).toBe(403);
  });

  it("refuses a caller with no session and a disabled user", async () => {
    const { a, send, db } = await setup();
    const anonymous = await send({}, "GET", "/api/push/subscriptions");
    db.prepare(
      "update users set disabled_at = 1 where email = 'a@example.test'",
    ).run();
    const disabled = await send(a, "GET", "/api/push/subscriptions");
    expect(anonymous.statusCode).toBe(401);
    expect(disabled.statusCode).toBe(401);
  });
});

describe("push public key and disabled push", () => {
  it("serves the public key when push is enabled", async () => {
    const { a, send } = await setup();
    const res = await send(a, "GET", "/api/push/public-key");
    expect(res.json()).toEqual({ publicKey: vapid.VAPID_PUBLIC_KEY });
    expect(res.body).not.toContain(vapid.VAPID_PRIVATE_KEY);
  });

  it("answers 404 on the key and subscription routes when push is disabled", async () => {
    const { a, send } = await setup(false);
    const codes = [
      (await send(a, "GET", "/api/push/public-key")).statusCode,
      (await send(a, "GET", "/api/push/subscriptions")).statusCode,
      (await send(a, "POST", "/api/push/subscriptions", sub(1))).statusCode,
    ];
    expect(codes).toEqual([404, 404, 404]);
  });
});

describe("push prefs", () => {
  it("defaults every trigger to on, then stores a change per user", async () => {
    const { a, b, send } = await setup();
    const all = { mail: true, invitation: true, reminder: true, overdue: true };
    expect((await send(a, "GET", "/api/push/prefs")).json()).toEqual(all);

    const put = await send(a, "PUT", "/api/push/prefs", {
      ...all,
      mail: false,
    });

    expect(put.json()).toEqual({ ...all, mail: false });
    expect((await send(a, "GET", "/api/push/prefs")).json().mail).toBe(false);
    expect((await send(b, "GET", "/api/push/prefs")).json()).toEqual(all);
  });

  it("keeps working when push is disabled and rejects a partial body", async () => {
    const { a, send } = await setup(false);
    const get = await send(a, "GET", "/api/push/prefs");
    const bad = await send(a, "PUT", "/api/push/prefs", { mail: false });
    expect(get.statusCode).toBe(200);
    expect(bad.statusCode).toBe(400);
  });
});
