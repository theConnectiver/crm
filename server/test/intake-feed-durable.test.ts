import { afterEach, describe, expect, it } from "vitest";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import {
  createFeedDetection,
  DETECTION_FEED_SUBSCRIBER,
} from "../src/intake/feedDetection.ts";
import {
  createFeedInvitation,
  INVITATION_FEED_SUBSCRIBER,
  MAX_ATTEMPTS,
} from "../src/intake/feedInvitation.ts";
import { MAX_PER_PASS } from "../src/intake/pendingQueue.ts";
import {
  createFeedSubscribers,
  type FeedHeader,
} from "../src/mail/feed/feedSubscribers.ts";
import { testConfig } from "./helpers.ts";

type Kind = "invitation" | "suggestion";

const header = (emailId: string): FeedHeader => ({
  emailId,
  fromName: "",
  fromAddress: "x@example.test",
  subject: "s",
  seen: false,
  inInbox: true,
});

const noJmap = () => {
  throw new Error("no JMAP in this test");
};

describe.each<Kind>(["invitation", "suggestion"])(
  "durable intake queue (%s consumer)",
  (kind) => {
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
      const scanned: string[] = [];
      const failing = new Set<string>();
      // Like the real scanners: skip a message already in intake_log, record
      // what was handled.
      const scan = async (
        _deps: unknown,
        user: { id: number },
        messageId: string,
      ) => {
        if (failing.has(`${user.id}:${messageId}`)) {
          throw new Error("Stalwart unavailable");
        }
        const done = db
          .prepare(
            "select 1 from intake_log where user_id = ? and kind = ? and message_id = ?",
          )
          .get(user.id, kind, messageId);
        if (done) return null;
        scanned.push(`${user.id}:${messageId}`);
        db.prepare(
          "insert into intake_log (user_id, kind, message_id, action, reason) values (?, ?, ?, 'skipped', 'stub')",
        ).run(user.id, kind, messageId);
        return { action: "skipped", reason: "stub" };
      };
      const warnings: string[] = [];
      /** A consumer as one process would build it; call twice for a restart. */
      const start = (options: { maxPending?: number } = {}) => {
        const log = { warn: (m: string) => warnings.push(m) };
        const consumer =
          kind === "invitation"
            ? createFeedInvitation({
                db,
                authservId: null,
                log,
                admin: noJmap,
                scan: scan as never,
                maxPending: options.maxPending,
              })
            : createFeedDetection({
                db,
                authservId: null,
                now: () => 0,
                log,
                admin: noJmap,
                scan: scan as never,
                maxPending: options.maxPending,
              });
        const subscribers = createFeedSubscribers();
        subscribers.subscribe(
          kind === "invitation"
            ? INVITATION_FEED_SUBSCRIBER
            : DETECTION_FEED_SUBSCRIBER,
          consumer.subscriber,
        );
        return {
          consumer,
          publish: (userId: number, ids: string[]) =>
            subscribers.publish({
              userId,
              emailIds: ids,
              headers: ids.map(header),
            }),
        };
      };
      const queued = (userId: number): number =>
        (
          db
            .prepare(
              "select count(*) as n from intake_pending where user_id = ? and consumer = ?",
            )
            .get(userId, kind) as { n: number }
        ).n;
      const logged = (userId: number) =>
        db
          .prepare(
            "select message_id, action from intake_log where user_id = ? and kind = ? order by id",
          )
          .all(userId, kind) as { message_id: string; action: string }[];
      return { db, addUser, scanned, failing, warnings, start, queued, logged };
    }

    it("hands the queued mails to the scanner, oldest first, after a restart", async () => {
      // Arrange: the first process queues three mails and stops before a pass.
      const t = setup();
      const a = t.addUser("a");
      await t.start().publish(a, ["m1", "m2", "m3"]);

      // Act: a new process starts and runs its first pass.
      await t.start().consumer.processPending();

      // Assert
      expect(t.scanned).toEqual([`${a}:m1`, `${a}:m2`, `${a}:m3`]);
      expect(t.queued(a)).toBe(0);
    });

    it("processes a burst of 1,050 mails, over the old 500 cap, across passes of MAX_PER_PASS with nothing dropped", async () => {
      // Arrange
      const t = setup();
      const a = t.addUser("a");
      const burst = Array.from({ length: 1_050 }, (_, i) => `m${i}`);
      const process = t.start();
      await process.publish(a, burst);
      expect(t.warnings).toEqual([]);

      // Act
      let passes = 0;
      while (t.queued(a) > 0) {
        await process.consumer.processPending();
        passes += 1;
        if (passes > 50) throw new Error("the queue does not drain");
      }

      // Assert
      expect(passes).toBe(Math.ceil(1_050 / MAX_PER_PASS));
      expect(t.scanned).toEqual(burst.map((id) => `${a}:${id}`));
    });

    it("finishes a burst that a restart cut in two, with no loss and no repeat", async () => {
      // Arrange
      const t = setup();
      const a = t.addUser("a");
      const burst = Array.from({ length: 250 }, (_, i) => `m${i}`);
      const first = t.start();
      await first.publish(a, burst);
      await first.consumer.processPending();
      expect(t.scanned).toHaveLength(MAX_PER_PASS);

      // Act: restart, then two more passes.
      const second = t.start();
      await second.consumer.processPending();
      await second.consumer.processPending();

      // Assert
      expect(t.scanned).toEqual(burst.map((id) => `${a}:${id}`));
      expect(t.logged(a)).toHaveLength(250);
      expect(t.queued(a)).toBe(0);
    });

    it("handles a message once when the feed names it twice in a batch or again after it was handled", async () => {
      // Arrange
      const t = setup();
      const a = t.addUser("a");
      const process = t.start();

      // Act
      await process.publish(a, ["m1", "m1", "m2"]);
      await process.publish(a, ["m2"]);
      await process.consumer.processPending();
      await process.publish(a, ["m1"]);
      await process.consumer.processPending();

      // Assert
      expect(t.scanned).toEqual([`${a}:m1`, `${a}:m2`]);
      expect(t.logged(a)).toEqual([
        { message_id: "m1", action: "skipped" },
        { message_id: "m2", action: "skipped" },
      ]);
      expect(t.queued(a)).toBe(0);
    });

    it("keeps the failed attempts across a restart: five in all, then the message is recorded failed and the next one is handled", async () => {
      // Arrange
      const t = setup();
      const a = t.addUser("a");
      t.failing.add(`${a}:bad`);
      const first = t.start();
      await first.publish(a, ["bad", "good"]);
      for (let pass = 0; pass < MAX_ATTEMPTS - 2; pass++) {
        await first.consumer.processPending();
      }

      // Act: restart; one more failing pass, then the fifth.
      const second = t.start();
      await second.consumer.processPending();
      expect(t.logged(a)).toEqual([]);
      await second.consumer.processPending();

      // Assert
      expect(t.logged(a)).toEqual([
        { message_id: "bad", action: "failed" },
        { message_id: "good", action: "skipped" },
      ]);
      expect(t.queued(a)).toBe(0);
    });

    it("refuses new mails above the queue bound, warns once per overflow, and never scans the refused ones", async () => {
      // Arrange: a queue bounded at three mails.
      const t = setup();
      const a = t.addUser("a");
      const process = t.start({ maxPending: 3 });

      // Act: a first burst of five overflows by two.
      await process.publish(a, ["m1", "m2", "m3", "m4", "m5"]);
      const afterFirstBurst = t.warnings.length;
      const queuedAfterFirstBurst = t.queued(a);
      // A second burst while the queue is still full overflows again.
      await process.publish(a, ["m6", "m7"]);
      await process.consumer.processPending();

      // Assert
      expect(queuedAfterFirstBurst).toBe(3);
      expect(afterFirstBurst).toBe(1);
      expect(t.warnings).toHaveLength(2);
      expect(t.scanned).toEqual([`${a}:m1`, `${a}:m2`, `${a}:m3`]);
      expect(t.queued(a)).toBe(0);
    });

    it("deletes the persisted queue of a user who was disabled in the meantime", async () => {
      // Arrange
      const t = setup();
      const a = t.addUser("a");
      await t.start().publish(a, ["m1", "m2"]);
      expect(t.queued(a)).toBe(2);
      t.db.prepare("update users set disabled_at = 1 where id = ?").run(a);

      // Act
      await t.start().consumer.processPending();

      // Assert
      expect(t.scanned).toEqual([]);
      expect(t.queued(a)).toBe(0);
    });
  },
);

describe("intake queues of the two consumers", () => {
  const dbs: Db[] = [];
  afterEach(() => {
    while (dbs.length > 0) dbs.pop()!.close();
  });

  it("are independent: the same mail is queued once per consumer and each pass empties only its own", async () => {
    // Arrange
    const db = openDatabase(testConfig().databasePath);
    migrate(db);
    dbs.push(db);
    const user = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values ('acc-a', 'a@example.test', 'user', 0)",
        )
        .run().lastInsertRowid,
    );
    const invitations = createFeedInvitation({
      db,
      authservId: null,
      admin: noJmap,
      scan: (async () => null) as never,
    });
    const appointments = createFeedDetection({
      db,
      authservId: null,
      now: () => 0,
      admin: noJmap,
      scan: (async () => null) as never,
    });
    const subscribers = createFeedSubscribers();
    subscribers.subscribe(INVITATION_FEED_SUBSCRIBER, invitations.subscriber);
    subscribers.subscribe(DETECTION_FEED_SUBSCRIBER, appointments.subscriber);
    const counts = () =>
      db
        .prepare(
          "select consumer, count(*) as n from intake_pending group by consumer order by consumer",
        )
        .all() as { consumer: string; n: number }[];

    // Act
    await subscribers.publish({
      userId: user,
      emailIds: ["m1", "m2"],
      headers: [header("m1"), header("m2")],
    });
    const queuedBoth = counts();
    await invitations.processPending();

    // Assert
    expect(queuedBoth).toEqual([
      { consumer: "invitation", n: 2 },
      { consumer: "suggestion", n: 2 },
    ]);
    expect(counts()).toEqual([{ consumer: "suggestion", n: 2 }]);
  });
});
