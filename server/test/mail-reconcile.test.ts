import { describe, expect, it } from "vitest";
import { createPushScheduler } from "../src/push/scheduler.ts";
import {
  createReconcile,
  reconcileTrigger,
} from "../src/mail/feed/reconcile.ts";
import { createBackfill } from "../src/mail/feed/backfill.ts";
import { createUserLock } from "../src/mail/feed/userLock.ts";
import { createIndexWriter } from "../src/mail/index/indexWriter.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import {
  account,
  DAY,
  email,
  feedSetup,
  recorder,
  simulatedClock,
  START,
} from "./mail-feed-helpers.ts";

const PAT = "pat@example.test";
const at = (days: number) => START - days * DAY;
const unreadIds = (scope: ReturnType<typeof mailScope>, userId: number) =>
  scope
    .listSince(userId, 0, 100)
    .filter((r) => r.unread)
    .map((r) => r.emailId)
    .sort();

/** A mailbox of e1..e5 (1 to 5 days old) and one message 40 days old, all indexed for acc-a. */
async function setup() {
  const emails = [
    ...[1, 2, 3, 4, 5].map((n) => email(`e${n}`, at(n))),
    email("old", at(40)),
  ];
  const t = await feedSetup({
    "acc-a": account("a@example.test", emails),
    "acc-b": account("b@example.test", [email("e1", at(1))]),
  });
  const a = t.addUser("a");
  const b = t.addUser("b");
  const clock = simulatedClock();
  const rec = recorder(clock);
  const writer = createIndexWriter(t.db, rec.actor);
  const rows = (ids: [string, number][]) =>
    ids.map(([emailId, receivedAt]) => ({
      emailId,
      receivedAt,
      direction: "in" as const,
      mailboxRole: "inbox",
      subject: `Subject ${emailId}`,
      from: [PAT],
      to: ["a@example.test"],
    }));
  writer.upsert(
    a,
    rows([
      ["e1", at(1)],
      ["e2", at(2)],
      ["e3", at(3)],
      ["e4", at(4)],
      ["e5", at(5)],
      ["old", at(40)],
    ]),
  );
  writer.upsert(b, rows([["e1", at(1)]]));
  const remote = t.server.account("acc-a");
  const reconcile = createReconcile({ db: t.db, admin: rec.admin, clock });
  return {
    t,
    a,
    b,
    clock,
    rec,
    remote,
    reconcile,
    user: { userId: a, accountId: "acc-a" },
    scope: mailScope(t.db),
  };
}

describe("reconcile", () => {
  it("drops deleted and trashed messages, fixes the role of a moved one and leaves the rest", async () => {
    const { remote, reconcile, user, scope, a } = await setup();
    remote.emails = remote.emails.filter((e) => e.id !== "e1");
    remote.emails.find((e) => e.id === "e2")!.mailboxIds = { "a-trash": true };
    remote.emails.find((e) => e.id === "e3")!.mailboxIds = { "a-sent": true };

    const result = await reconcile.run(user);

    expect(result).toMatchObject({ checked: 5, dropped: 2, fixed: 1 });
    expect(scope.getMessage(a, "e1")).toBeNull();
    expect(scope.getMessage(a, "e2")).toBeNull();
    expect(scope.getMessage(a, "e3")).toMatchObject({
      mailboxRole: "sent",
      direction: "out",
    });
    expect(scope.getMessage(a, "e4")).toMatchObject({ mailboxRole: "inbox" });
    expect(scope.getMessage(a, "e5")).toMatchObject({ mailboxRole: "inbox" });
    // e3, e4, e5 and the old one remain.
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(4);
  });

  it("only reads ids and folders, never a body or a preview", async () => {
    const { reconcile, user, rec } = await setup();

    await reconcile.run(user);

    const gets = rec.calls.filter((c) => c.method === "Email/get");
    expect(gets.length).toBeGreaterThan(0);
    for (const get of gets) {
      expect(get.args.properties).toEqual(["id", "mailboxIds", "keywords"]);
      expect((get.args.ids as string[]).length).toBeLessThanOrEqual(200);
    }
  });

  it("checks only the last 30 days and only the user's own account", async () => {
    const { remote, reconcile, user, scope, a, b, rec } = await setup();
    remote.emails = remote.emails.filter(
      (e) => e.id !== "e1" && e.id !== "old",
    );

    await reconcile.run(user);

    expect(scope.getMessage(a, "e1")).toBeNull();
    // 40 days old: outside the window, left to the validation on open.
    expect(scope.getMessage(a, "old")).not.toBeNull();
    // B has a message with the same id: untouched, and B's account was never read.
    expect(scope.getMessage(b, "e1")).not.toBeNull();
    expect(rec.calls.every((c) => c.args.accountId === "acc-a")).toBe(true);
  });

  it("changes nothing when Stalwart fails half way", async () => {
    const t = await setup();
    t.remote.emails = t.remote.emails.filter((e) => e.id !== "e1");
    const failing = recorder(t.clock, { killOnGet: 1 });
    const reconcile = createReconcile({
      db: t.t.db,
      admin: failing.admin,
      clock: t.clock,
    });

    await expect(reconcile.run(t.user)).rejects.toThrow("killed");

    expect(t.scope.getMessage(t.a, "e1")).not.toBeNull();
  });

  it("runs every 5 minutes on the scheduler", async () => {
    const { remote, reconcile, user, scope, a, clock } = await setup();
    remote.emails = remote.emails.filter((e) => e.id !== "e1");
    const intervals: number[] = [];
    const scheduler = createPushScheduler({
      triggers: [reconcileTrigger(reconcile, () => [user])],
      now: clock.now,
      schedule: (_fn, ms) => {
        intervals.push(ms);
        return () => {};
      },
    });

    scheduler.start();
    await scheduler.stop();

    expect(intervals).toEqual([5 * 60_000]);
    expect(scope.getMessage(a, "e1")).toBeNull();
  });

  it("flags indexed inbound messages unread for a user whose backfill is already done, and clears them once seen", async () => {
    // Arrange: rows indexed before the flag existed (all read), backfill finished.
    const { remote, reconcile, user, scope, a } = await setup();
    scope.setState(a, { cursor: null, backfillPos: "done" });
    expect(unreadIds(scope, a)).toEqual([]);

    // Act: first pass is the catch-up.
    await reconcile.run(user);

    // Assert: last 30 days only, the 40 day old row is outside the window.
    expect(unreadIds(scope, a)).toEqual(["e1", "e2", "e3", "e4", "e5"]);

    // Act: another client reads e2.
    remote.emails.find((e) => e.id === "e2")!.keywords = { $seen: true };
    const second = await reconcile.run(user);

    // Assert
    expect(unreadIds(scope, a)).toEqual(["e1", "e3", "e4", "e5"]);
    expect(second.refreshed).toBe(1);
  });

  it("never leaves an outgoing message unread, even when it was moved from the inbox", async () => {
    const { remote, reconcile, user, scope, a } = await setup();
    await reconcile.run(user);
    expect(unreadIds(scope, a)).toContain("e3");
    remote.emails.find((e) => e.id === "e3")!.mailboxIds = { "a-sent": true };

    await reconcile.run(user);

    expect(unreadIds(scope, a)).not.toContain("e3");
    expect(scope.getMessage(a, "e3")).toMatchObject({ direction: "out" });
  });

  it("does not touch the read state of another user", async () => {
    const { reconcile, user, scope, b } = await setup();

    await reconcile.run(user);

    expect(unreadIds(scope, b)).toEqual([]);
  });

  it("skips a user the backfill is working on, with no JMAP call", async () => {
    // Arrange
    const { t, a, clock, rec, user } = await setup();
    const lock = createUserLock();
    const reconcile = createReconcile({
      db: t.db,
      admin: rec.admin,
      clock,
      lock,
    });
    let release!: () => void;
    const held = lock.tryRun(
      a,
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    // Act
    const result = await reconcile.run(user);
    release();
    await held;

    // Assert
    expect(result.checked).toBe(0);
    expect(rec.calls).toHaveLength(0);
  });

  it("makes the backfill skip a user the reconcile is working on", async () => {
    // Arrange
    const { t, a, clock, rec, user } = await setup();
    const lock = createUserLock();
    const backfill = createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
      lock,
    });
    let release!: () => void;
    const held = lock.tryRun(
      a,
      () => new Promise<void>((resolve) => (release = resolve)),
    );

    // Act
    const result = await backfill.run(user);
    release();
    await held;

    // Assert
    expect(result).toEqual({ indexed: 0, skipped: 0, done: false });
    expect(rec.calls).toHaveLength(0);
  });

  it("does nothing once the server is stopping", async () => {
    const { t, clock, rec, user } = await setup();
    const reconcile = createReconcile({
      db: t.db,
      admin: rec.admin,
      clock,
      shouldStop: () => true,
    });

    await reconcile.runAll([user]);
    const direct = await reconcile.run(user);

    expect(rec.calls.filter((c) => c.method === "Email/get")).toHaveLength(0);
    expect(direct.checked).toBe(0);
  });

  it("ends a tick when its time budget is spent and starts with the next user on the following tick", async () => {
    // Arrange: both users lost e1 in the mailbox.
    const { t, a, b, clock, rec, remote, scope, user } = await setup();
    remote.emails = remote.emails.filter((e) => e.id !== "e1");
    t.server.account("acc-b").emails = [];
    const reconcile = createReconcile({
      db: t.db,
      admin: rec.admin,
      clock,
      tickBudgetMs: 1,
    });
    const other = { userId: b, accountId: "acc-b" };

    // Act: first tick reaches only the first user.
    await reconcile.runAll([user, other]);

    // Assert
    expect(scope.getMessage(a, "e1")).toBeNull();
    expect(scope.getMessage(b, "e1")).not.toBeNull();

    // Act: second tick starts with the user it had not reached.
    await reconcile.runAll([user, other]);

    // Assert
    expect(scope.getMessage(b, "e1")).toBeNull();
  });
});
