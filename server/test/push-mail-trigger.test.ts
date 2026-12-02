import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { pushPollerAdmin } from "../src/push/poller.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createPushScheduler } from "../src/push/scheduler.ts";
import { createPushSender, type Transport } from "../src/push/sender.ts";
import { createMailTrigger } from "../src/push/triggers/mail.ts";
import { testConfig } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";
import { createECDH } from "node:crypto";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const VAPID = {
  VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
  VAPID_PRIVATE_KEY: ecdh.getPrivateKey().toString("base64url"),
  VAPID_SUBJECT: "mailto:ops@example.test",
};
const START = Date.parse("2026-12-02T10:00:00Z");

type Sent = { endpoint: string; payload: Record<string, string> };

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup(withPush = true) {
  const server = await startFakeMailServer({ accounts: defaultMailAccounts() });
  const config = testConfig({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: server.key,
    ...(withPush ? VAPID : {}),
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  let clock = START;
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    now: () => clock,
  });
  current = { app, db, server };
  await app.ready();

  const sent: Sent[] = [];
  const transport: Transport = async (sub, body) => {
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    return { statusCode: 201 };
  };
  /** A scheduler with only the mail trigger: a new one models a server restart. */
  const makeScheduler = (
    sender = createPushSender({ db, config, now: () => clock, transport }),
    log?: { warn: (msg: string) => void },
  ) =>
    createPushScheduler({
      now: () => clock,
      triggers: [
        createMailTrigger({
          db,
          sender,
          admin: pushPollerAdmin,
          log,
        }),
      ],
    });
  const addUser = (n: "a" | "b", subscribed = true) => {
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
    );
    if (subscribed) {
      db.prepare(
        `insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
         values (?, ?, ?, ?, ?, '2026-01-01T00:00:00Z')`,
      ).run(
        `sub-${n}`,
        id,
        `https://web.push.apple.com/${n}`,
        randomBytes(65).toString("base64url"),
        randomBytes(16).toString("base64url"),
      );
    }
    return id;
  };
  const deliver = (
    n: "a" | "b",
    id: string,
    seconds: number,
    extra: Record<string, unknown> = {},
  ) =>
    server.account(`acc-${n}`).emails.push({
      id,
      mailboxIds: { [`${n}-inbox`]: true },
      keywords: {},
      from: [{ name: "Zoe", email: "zoe@client.test" }],
      subject: `Subject ${id}`,
      receivedAt: new Date(START + seconds * 1000).toISOString(),
      ...extra,
    });
  const at = (seconds: number) => {
    clock = START + seconds * 1000;
  };
  const jmapCallsFor = (account: string) =>
    server.accountsAsked.filter((a) => a === account).length;
  return {
    app,
    db,
    server,
    sent,
    makeScheduler,
    addUser,
    deliver,
    at,
    jmapCallsFor,
  };
}

describe("push mail trigger", () => {
  it("sends one push with the sender and subject for a new mail, once", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    expect(t.sent).toEqual([]);

    t.deliver("a", "n1", 30);
    t.at(60);
    await scheduler.tick();
    await scheduler.tick();

    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      endpoint: "https://web.push.apple.com/a",
      payload: { title: "Zoe", body: "Subject n1", url: "/mail?message=n1" },
    });
  });

  it("sends nothing for mail that was already there when polling began", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    t.at(60);
    await scheduler.tick();
    t.at(120);
    await scheduler.tick();
    expect(t.sent).toEqual([]);
  });

  it("coalesces a burst into one push saying how many messages arrived", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();

    t.deliver("a", "n1", 10);
    t.deliver("a", "n2", 20);
    t.deliver("a", "n3", 30);
    t.at(60);
    await scheduler.tick();

    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.payload).toMatchObject({
      body: "3 nouveaux messages",
      url: "/mail",
    });
  });

  it("does not resend after a restart on the same database", async () => {
    const t = await setup();
    t.addUser("a");
    await t.makeScheduler().tick();
    t.deliver("a", "n1", 30);
    t.at(60);
    await t.makeScheduler().tick();
    expect(t.sent).toHaveLength(1);

    t.at(120);
    await t.makeScheduler().tick();
    expect(t.sent).toHaveLength(1);

    t.deliver("a", "n2", 90);
    t.at(180);
    await t.makeScheduler().tick();
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]?.payload.body).toBe("Subject n2");
  });

  it("does not notify twice for two mails received in the same second", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "n1", 30);
    t.at(60);
    await scheduler.tick();
    t.deliver("a", "n2", 30);
    t.at(120);
    await scheduler.tick();
    await scheduler.tick();
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Subject n1",
      "Subject n2",
    ]);
  });

  it("does not poll a user without a subscription or with the mail switch off", async () => {
    const t = await setup();
    t.addUser("a", false);
    const b = t.addUser("b");
    t.db.prepare("insert into push_prefs (user_id, mail) values (?, 0)").run(b);
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "n1", 30);
    t.deliver("b", "n2", 30);
    t.at(60);
    await scheduler.tick();

    expect(t.sent).toEqual([]);
    expect(t.jmapCallsFor("acc-a")).toBe(0);
    expect(t.jmapCallsFor("acc-b")).toBe(0);
  });

  it("skips mail the user sent from their own address", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "own", 10, { from: [{ email: "A@example.test" }] });
    t.at(60);
    await scheduler.tick();
    expect(t.sent).toEqual([]);

    t.deliver("a", "n1", 70);
    t.at(120);
    await scheduler.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("skips mail that is not in the inbox", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "sent1", 10, { mailboxIds: { "a-sent": true } });
    t.at(60);
    await scheduler.tick();
    expect(t.sent).toEqual([]);
  });

  it("keeps notifying other users when one user's mailbox fails, and retries the failed one", async () => {
    const t = await setup();
    t.addUser("a");
    t.addUser("b");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "na", 30);
    t.deliver("b", "nb", 30);
    t.server.breakAccount("acc-a");
    t.at(60);
    await scheduler.tick();

    expect(t.sent.map((s) => s.endpoint)).toEqual([
      "https://web.push.apple.com/b",
    ]);

    t.server.healAccount("acc-a");
    t.at(120);
    await scheduler.tick();
    expect(t.sent.map((s) => s.endpoint)).toEqual([
      "https://web.push.apple.com/b",
      "https://web.push.apple.com/a",
    ]);
  });

  it("skips seen and draft mail and never resends it later", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "read", 10, { keywords: { $seen: true } });
    t.deliver("a", "draft", 20, { keywords: { $draft: true } });
    t.at(60);
    await scheduler.tick();
    expect(t.sent).toEqual([]);

    t.at(120);
    await scheduler.tick();
    t.deliver("a", "n1", 130);
    t.at(180);
    await scheduler.tick();
    expect(t.sent.map((s) => s.payload.body)).toEqual(["Subject n1"]);
  });

  it("logs a failed send, keeps serving other users, and does not retry it", async () => {
    const t = await setup();
    t.addUser("a");
    t.addUser("b");
    const warnings: string[] = [];
    const failing = {
      sendToUser: async (userId: number, ...rest: unknown[]) => {
        if (userId === 1) throw new Error("push service down");
        t.sent.push({ endpoint: `user-${userId}`, payload: {} });
        void rest;
        return undefined;
      },
    } as unknown as ReturnType<typeof createPushSender>;
    const scheduler = t.makeScheduler(failing, {
      warn: (m) => warnings.push(m),
    });
    await scheduler.tick();
    t.deliver("a", "na", 30);
    t.deliver("b", "nb", 30);
    t.at(60);
    await scheduler.tick();

    expect(t.sent.map((s) => s.endpoint)).toEqual(["user-2"]);
    expect(warnings.some((w) => w.includes("user 1"))).toBe(true);

    t.at(120);
    await scheduler.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("clips a subject of control and multibyte characters so the payload fits", async () => {
    const t = await setup();
    t.addUser("a");
    const scheduler = t.makeScheduler();
    await scheduler.tick();
    t.deliver("a", "n1", 30, {
      from: [{ name: "\u0001\u0002".repeat(80), email: "zoe@client.test" }],
      subject: "\u0001\u{1F600}\u00e9".repeat(200),
    });
    t.at(60);
    await scheduler.tick();

    expect(t.sent).toHaveLength(1);
    const sent = t.sent[0]!.payload;
    expect(Buffer.byteLength(JSON.stringify(sent))).toBeLessThanOrEqual(1024);
    expect(sent.body?.endsWith("…")).toBe(true);
  });

  it("is wired into the app only when push is configured", async () => {
    const on = await setup();
    expect(on.app.pushScheduler).not.toBeNull();
    await current?.app.close();
    current?.db.close();
    await current?.server.close();
    const off = await setup(false);
    expect(off.app.pushScheduler).toBeNull();
  });
});
