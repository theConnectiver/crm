import { describe, expect, it } from "vitest";
import { mailScope } from "../src/mail/index/mailScope.ts";
import { BACKFILL_DONE } from "../src/mail/feed/backfill.ts";
import { buildMailFeed } from "../src/mail/feed/wiring.ts";
import {
  account,
  email,
  feedSetup,
  simulatedClock,
  START,
} from "./mail-feed-helpers.ts";

const mailbox = (id: string) =>
  account(`${id}@example.test`, [email(`${id}1`, START - 60_000)]);

describe("backfill wiring", () => {
  it("fills every enabled user's index on a backfill tick and makes no JMAP call once they are done", async () => {
    // Arrange
    const t = await feedSetup({ "acc-a": mailbox("a"), "acc-b": mailbox("b") });
    const a = t.addUser("a");
    const b = t.addUser("b");
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    await feed.backfill.tick();

    // Assert
    const scope = mailScope(t.db);
    expect(scope.getMessage(a, "a1")).not.toBeNull();
    expect(scope.getMessage(b, "b1")).not.toBeNull();
    expect(scope.getState(a).backfillPos).toBe(BACKFILL_DONE);
    const requests = t.server.requests.length;
    await feed.backfill.tick();
    expect(t.server.requests).toHaveLength(requests);
  });

  it("leaves a disabled user alone", async () => {
    // Arrange
    const t = await feedSetup({ "acc-a": mailbox("a"), "acc-b": mailbox("b") });
    const a = t.addUser("a");
    const b = t.addUser("b");
    t.db.prepare("update users set disabled_at = 1 where id = ?").run(b);
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    await feed.backfill.tick();

    // Assert
    const scope = mailScope(t.db);
    expect(scope.getMessage(a, "a1")).not.toBeNull();
    expect(scope.getMessage(b, "b1")).toBeNull();
    expect(scope.getState(b).backfillPos).toBeNull();
  });

  it("does not run the backfill on a feed tick", async () => {
    // Arrange
    const t = await feedSetup({ "acc-a": mailbox("a") });
    const a = t.addUser("a");
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    await feed.scheduler.tick();

    // Assert
    expect(mailScope(t.db).getMessage(a, "a1")).toBeNull();
  });

  it("re-flags unread on a reconcile tick for a user whose backfill was already done", async () => {
    // Arrange: a row indexed before the flag existed, backfill finished, message still unseen.
    const t = await feedSetup({ "acc-a": mailbox("a") });
    const a = t.addUser("a");
    const scope = mailScope(t.db);
    scope.upsertMessages(a, [
      {
        emailId: "a1",
        threadId: null,
        receivedAt: START - 60_000,
        direction: "in",
        mailboxRole: "inbox",
        subject: "Subject a1",
        hasAttachment: false,
        senderVerified: null,
        unread: false,
        parties: [],
      },
    ]);
    scope.setState(a, { cursor: null, backfillPos: BACKFILL_DONE });
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    await feed.reconcile.tick();

    // Assert
    expect(scope.listSince(a, 0, 10)).toEqual([
      { emailId: "a1", mailboxRole: "inbox", unread: true },
    ]);
  });

  it("does not run the reconcile on a feed tick or a backfill tick", async () => {
    // Arrange
    const t = await feedSetup({ "acc-a": mailbox("a") });
    const a = t.addUser("a");
    const scope = mailScope(t.db);
    scope.upsertMessages(a, [
      {
        emailId: "gone",
        threadId: null,
        receivedAt: START - 60_000,
        direction: "in",
        mailboxRole: "inbox",
        subject: "x",
        hasAttachment: false,
        senderVerified: null,
        unread: false,
        parties: [],
      },
    ]);
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    await feed.scheduler.tick();
    await feed.backfill.tick();

    // Assert: the indexed row that is not in the mailbox is still there.
    expect(scope.getMessage(a, "gone")).not.toBeNull();
  });

  it("starts and stops the three schedulers cleanly", async () => {
    // Arrange
    const t = await feedSetup({ "acc-a": mailbox("a") });
    t.addUser("a");
    const feed = buildMailFeed({ db: t.db, clock: simulatedClock() });

    // Act
    feed.scheduler.start();
    const stopped = feed.scheduler.stop();

    // Assert
    await expect(stopped).resolves.toBeUndefined();
  });
});
