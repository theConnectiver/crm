import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { MAX_ATTEMPTS } from "../src/intake/feedInvitation.ts";
import {
  createFeedDetection,
  DETECTION_FEED_SUBSCRIBER,
  MAX_PENDING,
  MAX_PER_PASS,
} from "../src/intake/feedDetection.ts";
import {
  createFeedSubscribers,
  type FeedHeader,
} from "../src/mail/feed/feedSubscribers.ts";
import { testConfig } from "./helpers.ts";

describe("appointment consumer of the mail feed", () => {
  const dbs: Db[] = [];
  afterEach(() => {
    while (dbs.length > 0) dbs.pop()!.close();
  });

  function setup() {
    const db = openDatabase(testConfig().databasePath);
    migrate(db);
    dbs.push(db);
    const addUser = (n: string): number =>
      Number(
        db
          .prepare(
            "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
          )
          .run(`acc-${n}`, `${n}@example.test`).lastInsertRowid,
      );
    const seen: string[] = [];
    const failing = new Set<string>();
    const warnings: string[] = [];
    const consumer = createFeedDetection({
      db,
      authservId: null,
      now: () => 0,
      log: { warn: (m) => warnings.push(m) },
      admin: () => {
        throw new Error("no JMAP in this test");
      },
      scan: async (_deps, user, messageId) => {
        if (failing.has(`${user.id}:${messageId}`)) {
          throw new Error("Stalwart unavailable");
        }
        seen.push(`${user.id}:${messageId}`);
        return { action: "skipped", reason: "stub" };
      },
    });
    const subscribers = createFeedSubscribers();
    subscribers.subscribe(DETECTION_FEED_SUBSCRIBER, consumer.subscriber);
    const header = (emailId: string, inInbox = true): FeedHeader => ({
      emailId,
      fromName: "",
      fromAddress: "x@example.test",
      subject: "s",
      seen: false,
      inInbox,
    });
    const publish = (userId: number, ...headers: FeedHeader[]) =>
      subscribers.publish({
        userId,
        emailIds: headers.map((h) => h.emailId),
        headers,
      });
    const rows = (userId: number) =>
      db
        .prepare(
          "select message_id, action from intake_log where user_id = ? and kind = 'suggestion' order by id",
        )
        .all(userId) as { message_id: string; action: string }[];
    return {
      db,
      addUser,
      seen,
      failing,
      warnings,
      consumer,
      header,
      publish,
      rows,
    };
  }

  it("hands an Inbox mail to the detector on the next pass and ignores one outside the Inbox", async () => {
    const t = setup();
    const a = t.addUser("a");

    await t.publish(a, t.header("m1"), t.header("m2", false));
    expect(t.seen).toEqual([]);
    await t.consumer.processPending();

    expect(t.seen).toEqual([`${a}:m1`]);
  });

  it("still queues a user whose switch is off: the switch only gates the insertion", async () => {
    const t = setup();
    const a = t.addUser("a");
    t.db
      .prepare(
        "insert into intake_prefs (user_id, auto_invitations, auto_appointments) values (?, 0, 0)",
      )
      .run(a);

    await t.publish(a, t.header("m1"));
    await t.consumer.processPending();

    expect(t.seen).toEqual([`${a}:m1`]);
  });

  it("queues nothing for a disabled account and drops what was queued", async () => {
    const t = setup();
    const a = t.addUser("a");
    await t.publish(a, t.header("m1"));
    t.db.prepare("update users set disabled_at = 1 where id = ?").run(a);
    await t.consumer.processPending();
    await t.publish(a, t.header("m2"));
    await t.consumer.processPending();

    expect(t.seen).toEqual([]);
  });

  it("retries a failing message once per pass, gives up after five passes and goes on to the next", async () => {
    const t = setup();
    const a = t.addUser("a");
    t.failing.add(`${a}:bad`);
    await t.publish(a, t.header("bad"), t.header("good"));

    for (let pass = 0; pass < MAX_ATTEMPTS - 1; pass++) {
      await t.consumer.processPending();
      expect(t.seen).toEqual([]);
    }
    await t.consumer.processPending();

    expect(t.rows(a)).toEqual([{ message_id: "bad", action: "failed" }]);
    expect(t.seen).toEqual([`${a}:good`]);
  });

  it("keeps going with the other users when one user's scan fails", async () => {
    const t = setup();
    const a = t.addUser("a");
    const b = t.addUser("b");
    t.failing.add(`${a}:m1`);
    await t.publish(a, t.header("m1"));
    await t.publish(b, t.header("m1"));

    await t.consumer.processPending();

    expect(t.seen).toEqual([`${b}:m1`]);
  });

  it("bounds the work: at most MAX_PER_PASS messages per user per pass and MAX_PENDING queued", async () => {
    const t = setup();
    const a = t.addUser("a");
    const many = Array.from({ length: MAX_PENDING + 20 }, (_, i) =>
      t.header(`m${i}`),
    );
    await t.publish(a, ...many);
    expect(t.warnings.some((w) => /queue full/.test(w))).toBe(true);

    await t.consumer.processPending();
    expect(t.seen).toHaveLength(MAX_PER_PASS);
    await t.consumer.processPending();

    expect(t.seen).toHaveLength(2 * MAX_PER_PASS);
    expect(new Set(t.seen).size).toBe(t.seen.length);
  });
});
