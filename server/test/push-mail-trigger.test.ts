import { createECDH, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createFeedSubscribers } from "../src/mail/feed/feedSubscribers.ts";
import type { Transport } from "../src/push/sender.ts";
import { createMailPushSubscriber } from "../src/push/triggers/mail.ts";
import { testConfig } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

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
  | { app: FastifyInstance; db: Db; server: FakeMailServer }
  | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  const server = await startFakeMailServer({ accounts: defaultMailAccounts() });
  const config = testConfig({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: server.key,
    ...VAPID,
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  let clock = START;
  const sent: Sent[] = [];
  const transport: Transport = async (sub, body) => {
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    return { statusCode: 201 };
  };
  const app = await buildApp({
    config,
    db,
    logSink: () => {},
    now: () => clock,
    pushTransport: transport,
  });
  current = { app, db, server };
  await app.ready();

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
  const methodCalls = (account: string, method: string) =>
    server.requests.flatMap((r) => {
      const calls =
        (r.body as { methodCalls?: [string, Record<string, unknown>][] } | null)
          ?.methodCalls ?? [];
      return calls.filter(
        ([m, args]) => m === method && args.accountId === account,
      );
    });
  const tick = () => app.mailFeed.tick();
  return { app, db, server, sent, addUser, deliver, at, methodCalls, tick };
}

describe("push mail subscriber on the mail feed", () => {
  it("sends one push with the sender and subject for a new mail, once", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    expect(t.sent).toEqual([]);

    t.deliver("a", "n1", 30);
    t.at(60);
    await t.tick();
    await t.tick();

    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      endpoint: "https://web.push.apple.com/a",
      payload: {
        title: "Zoe",
        body: "Subject n1",
        url: "/mail?message=n1",
        tag: "mail",
      },
    });
  });

  it("notifies within one feed tick of the delivery", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "n1", 5);
    t.at(15);
    await t.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("sends nothing for mail that was already there when the feed began", async () => {
    const t = await setup();
    t.addUser("a");
    t.at(60);
    await t.tick();
    t.at(120);
    await t.tick();
    expect(t.sent).toEqual([]);
  });

  it("coalesces a burst into one push saying how many messages arrived", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "n1", 10);
    t.deliver("a", "n2", 20);
    t.deliver("a", "n3", 30);
    t.at(60);
    await t.tick();

    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]?.payload).toMatchObject({
      body: "3 nouveaux messages",
      url: "/mail",
    });
  });

  it("does not notify twice for two mails received in the same second", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "n1", 30);
    t.at(60);
    await t.tick();
    t.deliver("a", "n2", 30);
    t.at(120);
    await t.tick();
    expect(t.sent.map((s) => s.payload.body)).toEqual([
      "Subject n1",
      "Subject n2",
    ]);
  });

  it("does not push for a user without a subscription or with the mail switch off", async () => {
    const t = await setup();
    t.addUser("a", false);
    const b = t.addUser("b");
    t.db.prepare("insert into push_prefs (user_id, mail) values (?, 0)").run(b);
    await t.tick();
    t.deliver("a", "n1", 30);
    t.deliver("b", "n2", 30);
    t.at(60);
    await t.tick();
    expect(t.sent).toEqual([]);
  });

  it("skips mail the user sent from their own address", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "own", 10, { from: [{ email: "A@example.test" }] });
    t.at(60);
    await t.tick();
    expect(t.sent).toEqual([]);

    t.deliver("a", "n1", 70);
    t.at(120);
    await t.tick();
    expect(t.sent).toHaveLength(1);
  });

  it("skips mail that is not in the inbox", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "sent1", 10, { mailboxIds: { "a-sent": true } });
    t.at(60);
    await t.tick();
    expect(t.sent).toEqual([]);
  });

  it("skips seen and draft mail and never resends it later", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "read", 10, { keywords: { $seen: true } });
    t.deliver("a", "draft", 20, { keywords: { $draft: true } });
    t.at(60);
    await t.tick();
    expect(t.sent).toEqual([]);

    t.at(120);
    await t.tick();
    t.deliver("a", "n1", 130);
    t.at(180);
    await t.tick();
    expect(t.sent.map((s) => s.payload.body)).toEqual(["Subject n1"]);
  });

  it("keeps notifying other users when one user's mailbox fails, and retries the failed one", async () => {
    const t = await setup();
    t.addUser("a");
    t.addUser("b");
    await t.tick();
    t.deliver("a", "na", 30);
    t.deliver("b", "nb", 30);
    t.server.breakAccount("acc-a");
    t.at(60);
    await t.tick();
    expect(t.sent.map((s) => s.endpoint)).toEqual([
      "https://web.push.apple.com/b",
    ]);

    t.server.healAccount("acc-a");
    t.at(120);
    await t.tick();
    // The failed user is retried in the feed's best-effort lane, not awaited by the tick.
    await vi.waitFor(() =>
      expect(t.sent.map((s) => s.endpoint)).toEqual([
        "https://web.push.apple.com/b",
        "https://web.push.apple.com/a",
      ]),
    );
  });

  it("clips a subject of control and multibyte characters so the payload fits", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "n1", 30, {
      from: [{ name: "\u0001\u0002".repeat(80), email: "zoe@client.test" }],
      subject: "\u0001\u{1F600}é".repeat(200),
    });
    t.at(60);
    await t.tick();

    expect(t.sent).toHaveLength(1);
    const sent = t.sent[0]!.payload;
    expect(Buffer.byteLength(JSON.stringify(sent))).toBeLessThanOrEqual(1024);
    expect(sent.body?.endsWith("…")).toBe(true);
  });

  it("never writes the push_cursors mail cursor", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    t.deliver("a", "n1", 30);
    t.at(60);
    await t.tick();
    expect(t.sent).toHaveLength(1);
    const rows = t.db
      .prepare("select count(*) as n from push_cursors where kind = 'mail'")
      .get() as { n: number };
    expect(rows.n).toBe(0);
  });

  it("adds no JMAP query of its own: one Email/query and one Email/get per user per tick", async () => {
    const t = await setup();
    t.addUser("a");
    await t.tick();
    const queries = t.methodCalls("acc-a", "Email/query").length;
    const gets = t.methodCalls("acc-a", "Email/get").length;
    t.deliver("a", "n1", 30);
    t.at(60);
    await t.tick();
    expect(t.sent).toHaveLength(1);
    expect(t.methodCalls("acc-a", "Email/query").length - queries).toBe(1);
    expect(t.methodCalls("acc-a", "Email/get").length - gets).toBe(1);
  });

  it("is registered on the app's feed by default", async () => {
    const t = await setup();
    expect(t.app.mailFeedSubscribers.size).toBeGreaterThanOrEqual(1);
  });
});

describe("mail push subscriber in isolation", () => {
  it("lets the feed log a failed send and does not retry it", async () => {
    const t = await setup();
    t.addUser("a");
    const warnings: string[] = [];
    const subscribers = createFeedSubscribers();
    subscribers.subscribe(
      "push-mail",
      createMailPushSubscriber({
        db: t.db,
        sender: {
          sendToUser: async () => {
            throw new Error("push service down");
          },
        },
      }),
    );
    const batch = {
      userId: 1,
      emailIds: ["n1"],
      headers: [
        {
          emailId: "n1",
          fromName: "Zoe",
          fromAddress: "zoe@client.test",
          subject: "Hello",
          seen: false,
          inInbox: true,
        },
      ],
    };
    await expect(
      subscribers.publish(batch, { warn: (m) => warnings.push(m) }),
    ).resolves.toBeUndefined();
    expect(warnings).toEqual(["feed: subscriber push-mail failed (Error)"]);
  });

  it("falls back to the address when the sender has no display name and to a placeholder without subject", async () => {
    const t = await setup();
    t.addUser("a");
    const calls: { title: string; body: string }[] = [];
    const subscriber = createMailPushSubscriber({
      db: t.db,
      sender: {
        sendToUser: async (_id, payload) => {
          calls.push({ title: payload.title, body: payload.body });
          return { sent: 1, failed: 0 };
        },
      },
    });
    await subscriber({
      userId: 1,
      emailIds: ["n1"],
      headers: [
        {
          emailId: "n1",
          fromName: "",
          fromAddress: "zoe@client.test",
          subject: "",
          seen: false,
          inInbox: true,
        },
      ],
    });
    expect(calls).toEqual([{ title: "zoe@client.test", body: "(sans objet)" }]);
  });
});
