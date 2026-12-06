import { describe, expect, it } from "vitest";
import {
  BACKFILL_DONE,
  BACKFILL_PAGE,
  createBackfill,
} from "../src/mail/feed/backfill.ts";
import { HEADER_PROPERTIES } from "../src/mail/feed/indexHeaders.ts";
import { mailScope } from "../src/mail/index/mailScope.ts";
import {
  account,
  countRows,
  email,
  feedSetup,
  MINUTE,
  recorder,
  simulatedClock,
} from "./mail-feed-helpers.ts";

const T0 = Date.parse("2026-11-01T00:00:00Z");
const PAT = "pat@example.test";
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => email(`e${i}`, T0 + i * MINUTE));

describe("backfill", () => {
  it("indexes the whole mailbox from headers only, 200 ids per page", async () => {
    const t = await feedSetup({
      "acc-a": account("a@example.test", many(450)),
    });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);
    const backfill = createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    });

    const result = await backfill.run({ userId: a, accountId: "acc-a" });

    expect(result.done).toBe(true);
    expect(countRows(t.db, "mail_index", a)).toBe(450);
    const scope = mailScope(t.db);
    expect(scope.getState(a).backfillPos).toBe(BACKFILL_DONE);
    expect(scope.getCorrespondent(a, PAT)?.messageCount).toBe(450);
    const gets = rec.calls.filter((c) => c.method === "Email/get");
    expect(gets.length).toBeGreaterThan(1);
    for (const get of gets) {
      expect(get.args.properties).toEqual([...HEADER_PROPERTIES]);
      expect((get.args.ids as string[]).length).toBeLessThanOrEqual(
        BACKFILL_PAGE,
      );
    }
    for (const query of rec.calls.filter((c) => c.method === "Email/query")) {
      expect(query.args.limit).toBe(BACKFILL_PAGE);
    }
    expect(JSON.stringify(t.server.requests.map((r) => r.body))).not.toContain(
      "BodyValues",
    );
  });

  it("resumes after a kill at the saved backfill_pos instead of starting over", async () => {
    const t = await feedSetup({
      "acc-a": account("a@example.test", many(450)),
    });
    const a = t.addUser("a");
    const user = { userId: a, accountId: "acc-a" };
    const clock = simulatedClock();
    const killed = recorder(clock, { killOnGet: 2 });
    const first = createBackfill({
      db: t.db,
      actor: killed.actor,
      admin: killed.admin,
      clock,
    });

    await expect(first.run(user)).rejects.toThrow("killed");

    expect(countRows(t.db, "mail_index", a)).toBe(BACKFILL_PAGE);
    const saved = mailScope(t.db).getState(a).backfillPos;
    expect(saved).not.toBeNull();
    expect(saved).not.toBe(BACKFILL_DONE);

    const resumed = recorder(clock);
    const second = createBackfill({
      db: t.db,
      actor: resumed.actor,
      admin: resumed.admin,
      clock,
    });
    const result = await second.run(user);

    expect(result.done).toBe(true);
    expect(countRows(t.db, "mail_index", a)).toBe(450);
    const firstQuery = resumed.calls.find((c) => c.method === "Email/query")!;
    expect(firstQuery.args.filter).toHaveProperty("before");
    const fetched = resumed.calls
      .filter((c) => c.method === "Email/get")
      .flatMap((c) => c.args.ids as string[]);
    // 250 not yet indexed plus the one message of the boundary second.
    expect(fetched).toHaveLength(252);
    expect(fetched).not.toContain("e449");
  });

  it("does nothing once done", async () => {
    const t = await feedSetup({ "acc-a": account("a@example.test", many(3)) });
    const a = t.addUser("a");
    const user = { userId: a, accountId: "acc-a" };
    const clock = simulatedClock();
    const rec = recorder(clock);
    const backfill = createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    });
    await backfill.run(user);
    const callsAfterFirstRun = rec.calls.length;

    const again = await backfill.run(user);

    expect(again).toEqual({ indexed: 0, skipped: 0, done: true });
    expect(rec.calls).toHaveLength(callsAfterFirstRun);
  });

  it("makes at most one request per second and finishes 10 000 mails in under 5 minutes of simulated time", async () => {
    const t = await feedSetup({
      "acc-a": account("a@example.test", many(10_000)),
    });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);
    const backfill = createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    });
    const started = clock.now();

    await backfill.run({ userId: a, accountId: "acc-a" });

    const times = rec.calls.map((c) => c.at);
    expect(times.length).toBeGreaterThan(100);
    for (let i = 1; i < times.length; i++) {
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(1000);
    }
    expect(clock.now() - started).toBeLessThan(5 * 60_000);
    expect(countRows(t.db, "mail_index", a)).toBe(10_000);
  }, 120_000);

  it("leaves trash, junk and drafts out and reads the direction from the folder role", async () => {
    const emails = [
      email("e1", T0 + 1 * MINUTE),
      email("e2", T0 + 2 * MINUTE, { mailboxIds: { "a-sent": true } }),
      email("e3", T0 + 3 * MINUTE, { mailboxIds: { "a-trash": true } }),
      email("e4", T0 + 4 * MINUTE, { mailboxIds: { "a-junk": true } }),
      email("e5", T0 + 5 * MINUTE, { mailboxIds: { "a-drafts": true } }),
      email("e6", T0 + 6 * MINUTE, {
        mailboxIds: { "a-inbox": true, "a-trash": true },
      }),
      email("e7", T0 + 7 * MINUTE, { mailboxIds: { "a-clients": true } }),
    ];
    const t = await feedSetup({ "acc-a": account("a@example.test", emails) });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);
    await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    }).run({ userId: a, accountId: "acc-a" });

    const scope = mailScope(t.db);
    expect(scope.getMessage(a, "e1")).toMatchObject({
      direction: "in",
      mailboxRole: "inbox",
    });
    expect(scope.getMessage(a, "e2")).toMatchObject({
      direction: "out",
      mailboxRole: "sent",
    });
    for (const id of ["e3", "e4", "e5"]) {
      expect(scope.getMessage(a, id)).toBeNull();
    }
    expect(scope.getMessage(a, "e6")).toMatchObject({ mailboxRole: "inbox" });
    expect(scope.getMessage(a, "e7")).toMatchObject({
      direction: "in",
      mailboxRole: null,
    });
  });

  it("clips and skips poison messages and still indexes the rest", async () => {
    const hugeRecipients = [
      { name: null, email: `${"l".repeat(400)}@example.test` },
      ...Array.from({ length: 2000 }, (_, i) => ({
        name: null,
        email: `r${i}@example.test`,
      })),
    ];
    const emails = [
      email("p1", T0 + 3 * MINUTE, {
        subject: "x".repeat(5000),
        to: hugeRecipients,
      }),
      email("p2", T0, { receivedAt: "not a date" }),
      email("bad id!", T0 + 2 * MINUTE),
      email("n1", T0 + 1 * MINUTE),
    ];
    const t = await feedSetup({ "acc-a": account("a@example.test", emails) });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);

    const result = await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    }).run({ userId: a, accountId: "acc-a" });

    expect(result).toMatchObject({ done: true, indexed: 2, skipped: 2 });
    const scope = mailScope(t.db);
    expect(scope.getMessage(a, "p1")?.subject).toHaveLength(200);
    expect(scope.getMessage(a, "n1")).not.toBeNull();
    expect(scope.getMessage(a, "p2")).toBeNull();
    // one sender plus the first 100 valid recipients; the 413-character address is refused.
    const parties = t.db
      .prepare(
        "select count(*) n from mail_party where user_id = ? and email_id = 'p1'",
      )
      .get(a) as { n: number };
    expect(parties.n).toBe(101);
  });

  it("moves past a full page of excluded messages", async () => {
    const trash = Array.from({ length: 250 }, (_, i) =>
      email(`t${i}`, T0 + (i + 1) * MINUTE, {
        mailboxIds: { "a-trash": true },
      }),
    );
    const emails = [...trash, email("old", T0)];
    const t = await feedSetup({ "acc-a": account("a@example.test", emails) });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);

    const result = await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    }).run({ userId: a, accountId: "acc-a" });

    expect(result.done).toBe(true);
    expect(countRows(t.db, "mail_index", a)).toBe(1);
    expect(mailScope(t.db).getMessage(a, "old")).not.toBeNull();
  });

  it("stops looping when more than a page arrived in one second", async () => {
    const emails = Array.from({ length: 450 }, (_, i) => email(`s${i}`, T0));
    const t = await feedSetup({ "acc-a": account("a@example.test", emails) });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);
    const warns: string[] = [];

    const result = await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
      log: { warn: (m) => warns.push(m) },
    }).run({ userId: a, accountId: "acc-a" });

    expect(result.done).toBe(true);
    expect(countRows(t.db, "mail_index", a)).toBe(BACKFILL_PAGE);
    expect(warns.some((w) => /same second/.test(w))).toBe(true);
  });

  it("keeps filling the other users when one user's run fails, and retries the failed one", async () => {
    const t = await feedSetup({
      "acc-a": account("a@example.test", [email("a1", T0)]),
      "acc-b": account("b@example.test", [email("b1", T0)]),
    });
    const a = t.addUser("a");
    const b = t.addUser("b");
    const users = [
      { userId: a, accountId: "acc-a" },
      { userId: b, accountId: "acc-b" },
    ];
    const clock = simulatedClock();
    const warns: string[] = [];
    const failing = recorder(clock, { failAccount: "acc-a" });
    await createBackfill({
      db: t.db,
      actor: failing.actor,
      admin: failing.admin,
      clock,
      log: { warn: (m) => warns.push(m) },
    }).runAll(users);

    const scope = mailScope(t.db);
    expect(scope.getMessage(b, "b1")).not.toBeNull();
    expect(scope.getMessage(a, "a1")).toBeNull();
    expect(warns).toHaveLength(1);

    const healthy = recorder(clock);
    await createBackfill({
      db: t.db,
      actor: healthy.actor,
      admin: healthy.admin,
      clock,
    }).runAll(users);
    expect(scope.getMessage(a, "a1")).not.toBeNull();
  });

  it("derives unread from $seen for incoming mail and never for outgoing mail", async () => {
    // Arrange
    const t = await feedSetup({
      "acc-a": account("a@example.test", [
        email("new1", T0),
        email("read1", T0 + MINUTE, { keywords: { $seen: true } }),
        email("out1", T0 + 2 * MINUTE, {
          mailboxIds: { "a-sent": true },
          from: [{ name: "Me", email: "a@example.test" }],
          to: [{ name: null, email: PAT }],
        }),
      ]),
    });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);

    // Act
    await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    }).run({ userId: a, accountId: "acc-a" });

    // Assert
    const scope = mailScope(t.db);
    expect(
      scope
        .conversationMessages(a, [PAT], null, 10)
        .map((m) => [m.emailId, m.unread]),
    ).toEqual([
      ["out1", false],
      ["read1", false],
      ["new1", true],
    ]);
    expect(scope.conversationAddresses(a).map((c) => c.unreadCount)).toEqual([
      1,
    ]);
  });

  it("returns between pages when asked to stop, keeps the position, and a later run finishes", async () => {
    // Arrange
    const t = await feedSetup({
      "acc-a": account("a@example.test", many(450)),
    });
    const a = t.addUser("a");
    const clock = simulatedClock();
    const rec = recorder(clock);
    const gets = () => rec.calls.filter((c) => c.method === "Email/get").length;

    // Act
    const first = await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
      shouldStop: () => gets() >= 1,
    }).run({ userId: a, accountId: "acc-a" });

    // Assert
    const scope = mailScope(t.db);
    expect(first.done).toBe(false);
    expect(countRows(t.db, "mail_index", a)).toBe(BACKFILL_PAGE);
    expect(scope.getState(a).backfillPos).not.toBeNull();
    expect(scope.getState(a).backfillPos).not.toBe(BACKFILL_DONE);

    const rest = await createBackfill({
      db: t.db,
      actor: rec.actor,
      admin: rec.admin,
      clock,
    }).run({ userId: a, accountId: "acc-a" });
    expect(rest.done).toBe(true);
    expect(countRows(t.db, "mail_index", a)).toBe(450);
  });
});
