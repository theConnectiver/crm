import { afterEach, describe, expect, it } from "vitest";
import { authorizeCalendarIndexer } from "../src/auth/guard.ts";
import { stalwartAs } from "../src/stalwart/admin/index.ts";
import { eventScope } from "../src/calendar/eventIndex.ts";
import { purgeEventIndexOf } from "../src/calendar/eventIndexPurge.ts";
import {
  createAppointmentSink,
  createEventIndexSync,
  createEventIndexWriter,
} from "../src/calendar/eventIndexSync.ts";
import { makeCalendarApp, SAME_SITE } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const PAT = "pat@example.test";
const jsEvent = (uid: string, extra: Record<string, unknown> = {}) => ({
  uid,
  title: `Title of ${uid}`,
  start: "2026-12-10T10:00:00",
  duration: "PT1H",
  calendarIds: { "cal-a": true },
  participants: {
    o: { email: "a@example.test", roles: { owner: true } },
    p: { email: "Pat@Example.TEST" },
  },
  ...extra,
});

async function setup(options: { now?: () => number; warn?: string[] } = {}) {
  ctx = await makeCalendarApp();
  const { db, server } = ctx;
  const idOf = (accountId: string) =>
    (
      db
        .prepare("select id from users where stalwart_account_id = ?")
        .get(accountId) as { id: number }
    ).id;
  const actor = authorizeCalendarIndexer();
  const sync = createEventIndexSync({
    db,
    actor,
    admin: () => stalwartAs(actor),
    now: options.now,
    log: { warn: (m) => options.warn?.push(m) },
  });
  const dump = (userId: number) => ({
    events: db
      .prepare(
        "select uid, jmap_id, start_at, end_at, title, organizer from event_index where user_id = ? order by uid",
      )
      .all(userId),
    attendees: db
      .prepare(
        "select uid, address_norm from event_attendee where user_id = ? order by uid, address_norm",
      )
      .all(userId),
  });
  return {
    db,
    server,
    sync,
    scope: eventScope(db),
    a: idOf("acc-a"),
    b: idOf("acc-b"),
    dump,
  };
}

describe("event index sync (D-H8: CalendarEvent/changes poll)", () => {
  it("indexes a user's events on the first pass and finds them by attendee, for that user only", async () => {
    const { server, sync, scope, a, b } = await setup();
    server.seed("acc-a", jsEvent("ua"));
    server.seed("acc-b", jsEvent("ub"));
    await sync.run();
    expect(scope.listByAddress(a, PAT).map((e) => e.uid)).toEqual(["ua"]);
    expect(scope.listByAddress(b, PAT).map((e) => e.uid)).toEqual(["ub"]);
  });

  it("follows creates, updates, destroys and cancellations from the change feed", async () => {
    const { server, sync, scope, a } = await setup();
    const keep = server.seed("acc-a", jsEvent("keep"));
    const gone = server.seed("acc-a", jsEvent("gone"));
    const cancel = server.seed("acc-a", jsEvent("cancel"));
    await sync.run();
    expect(scope.listByAddress(a, PAT)).toHaveLength(3);

    server.seed("acc-a", jsEvent("fresh"));
    server.reseed("acc-a", keep, jsEvent("keep", { title: "Renamed" }));
    server.unseed("acc-a", gone);
    server.reseed("acc-a", cancel, jsEvent("cancel", { status: "cancelled" }));
    await sync.run();

    expect(
      scope
        .listByAddress(a, PAT)
        .map((e) => `${e.uid}:${e.title}`)
        .sort(),
    ).toEqual(["fresh:Title of fresh", "keep:Renamed"]);
  });

  it("clips a long title", async () => {
    const { server, sync, scope, a } = await setup();
    server.seed("acc-a", jsEvent("long", { title: "z".repeat(900) }));
    await sync.run();
    expect(scope.getEvent(a, "long")!.title).toHaveLength(200);
  });

  it("a rebuild from scratch equals the incremental result", async () => {
    const { server, sync, scope, a, db, dump } = await setup();
    const one = server.seed("acc-a", jsEvent("one"));
    server.seed("acc-a", jsEvent("two"));
    await sync.run();
    server.seed("acc-a", jsEvent("three"));
    server.reseed("acc-a", one, jsEvent("one", { title: "Changed" }));
    server.unseed("acc-a", server.seed("acc-a", jsEvent("transient")));
    await sync.run();
    const incremental = dump(a);

    purgeEventIndexOf(db, "acc-a");
    expect(scope.getState(a).cursor).toBeNull();
    await sync.run();

    expect(dump(a)).toEqual(incremental);
    expect(incremental.events).toHaveLength(3);
  });

  it("drops the state and rebuilds on invalidArguments (an invalid or old state)", async () => {
    const { server, sync, scope, a, dump } = await setup();
    server.seed("acc-a", jsEvent("one"));
    await sync.run();
    server.seed("acc-a", jsEvent("two"));
    scope.setState(a, { cursor: "0", reconciledAt: null }, 1);
    await sync.run();
    expect(dump(a).events.map((e) => (e as { uid: string }).uid)).toEqual([
      "one",
      "two",
    ]);
    expect(scope.getState(a).cursor).toMatch(/^v\d+$/);
  });

  it("rebuilds on cannotCalculateChanges and drops what the calendar lost meanwhile", async () => {
    const { server, sync, a, dump } = await setup();
    const one = server.seed("acc-a", jsEvent("one"));
    server.seed("acc-a", jsEvent("two"));
    await sync.run();
    server.unseed("acc-a", one);
    server.truncateChanges("acc-a");
    await sync.run();
    expect(dump(a).events.map((e) => (e as { uid: string }).uid)).toEqual([
      "two",
    ]);
  });

  it("the reconcile removes an indexed event the calendar no longer holds", async () => {
    let clock = Date.parse("2026-12-05T00:00:00Z");
    const { server, sync, scope, a, db } = await setup({ now: () => clock });
    server.seed("acc-a", jsEvent("one"));
    await sync.run();
    // A row the change feed never told us about (a missed destroy).
    scope.upsertEvents(a, [
      {
        uid: "ghost",
        jmapId: "evX",
        start: Date.parse("2026-12-06T10:00:00Z"),
        end: Date.parse("2026-12-06T11:00:00Z"),
        title: "ghost",
        organizer: "",
        attendees: [PAT],
      },
    ]);
    clock += 16 * 60_000;
    await sync.run();
    expect(scope.getEvent(a, "ghost")).toBeNull();
    expect(scope.getEvent(a, "one")).not.toBeNull();
    expect(db.prepare("select count(*) as n from event_index").get()).toEqual({
      n: 1,
    });
  });

  it("one user's failure is isolated and logged without any title or address", async () => {
    const warn: string[] = [];
    const { server, sync, scope, a, db } = await setup({ warn });
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-ghost', 'ghost@example.test', 'user', 0)",
    ).run();
    server.seed("acc-a", jsEvent("ua"));
    await sync.run();
    expect(scope.getEvent(a, "ua")).not.toBeNull();
    expect(warn.length).toBeGreaterThan(0);
    for (const line of warn) {
      expect(line).toMatch(/^event-index: sync failed \(\w+\)$/);
    }
  });

  it("skips a disabled user", async () => {
    const { server, sync, scope, a, db } = await setup();
    db.prepare("update users set disabled_at = 1 where id = ?").run(a);
    server.seed("acc-a", jsEvent("ua"));
    await sync.run();
    expect(scope.getEvent(a, "ua")).toBeNull();
  });
});

describe("a disable cannot be undone by a late write", () => {
  const row = {
    uid: "late",
    jmapId: "j1",
    start: 1,
    end: 2,
    title: "t",
    organizer: "",
    attendees: ["pat@example.test"],
  };

  it("writes nothing for a user disabled after the enabled list was read", async () => {
    const { scope, a, db } = await setup();
    scope.upsertEvents(a, [row]);
    purgeEventIndexOf(db, "acc-a");
    db.prepare("update users set disabled_at = 1 where id = ?").run(a);

    scope.upsertEvents(a, [row]);
    scope.replaceAll(a, [row], "cur", 5);
    scope.setState(a, { cursor: "c", reconciledAt: 1 }, 5);
    scope.deleteByUid(a, ["late"]);
    scope.deleteByJmapId(a, ["j1"]);

    expect(scope.getEvent(a, "late")).toBeNull();
    expect(scope.getState(a)).toEqual({ cursor: null, reconciledAt: null });
  });

  it("a user disabled between the calendar fetch and the write stays empty", async () => {
    const { server, sync, scope, a, db } = await setup();
    server.seed("acc-a", jsEvent("ua"));
    await sync.run();
    expect(scope.getEvent(a, "ua")).not.toBeNull();
    // Disable (with purge) lands, then a pass that started earlier writes.
    db.prepare("update users set disabled_at = 1 where id = ?").run(a);
    purgeEventIndexOf(db, "acc-a");
    const actor = authorizeCalendarIndexer();
    const writer = createEventIndexWriter(db, actor);
    writer.rebuild(a, [jsEvent("ua") as never], "cursor", Date.now());
    writer.apply(a, [jsEvent("ub") as never]);
    expect(scope.getEvent(a, "ua")).toBeNull();
    expect(scope.getEvent(a, "ub")).toBeNull();
    expect(scope.getState(a).cursor).toBeNull();
  });

  it("the appointments sink does not index a disabled organizer", async () => {
    const { scope, a, db } = await setup();
    purgeEventIndexOf(db, "acc-a");
    db.prepare("update users set disabled_at = 1 where id = ?").run(a);
    const sink = createAppointmentSink(
      db,
      createEventIndexWriter(db, authorizeCalendarIndexer()),
    );
    const event = {
      uid: "appt",
      title: "x",
      start: "2026-12-01T09:00:00Z",
      end: "2026-12-01T10:00:00Z",
      status: "confirmed",
      organizer: "a@example.test",
      participants: [{ email: "g@outside.test" }],
    };
    sink.record("acc-a", event);
    expect(scope.getEvent(a, "appt")).toBeNull();
  });

  it("logs a warning and does not throw when the index write fails", async () => {
    const { db } = await setup();
    const warnings: string[] = [];
    const writer = {
      ...createEventIndexWriter(db, authorizeCalendarIndexer()),
      upsertRows: () => {
        throw new Error("disk full");
      },
    };
    const sink = createAppointmentSink(db, writer, {
      warn: (m) => warnings.push(m),
    });
    expect(() =>
      sink.record("acc-a", {
        uid: "appt",
        title: "x",
        start: "2026-12-01T09:00:00Z",
        end: "2026-12-01T10:00:00Z",
        status: "confirmed",
        organizer: "a@example.test",
        participants: [],
      }),
    ).not.toThrow();
    expect(warnings).toEqual([expect.stringContaining("disk full")]);
  });
});

describe("appointments feed through the route", () => {
  it("an appointment created over HTTP is in the organizer's index at once, and cancelling removes it", async () => {
    ctx = await makeCalendarApp();
    const { app, a, b, db } = ctx;
    const res = await app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/appointments",
      headers: { ...a.headers, ...SAME_SITE },
      payload: {
        title: "Kick-off",
        start: "2026-12-01T09:00:00Z",
        end: "2026-12-01T10:00:00Z",
        participants: [{ email: "guest@outside.test" }],
      },
    });
    expect(res.statusCode).toBe(201);
    const uid = res.json().uid as string;
    const scope = eventScope(db);
    const idOf = (acc: string) =>
      (
        db
          .prepare("select id from users where stalwart_account_id = ?")
          .get(acc) as { id: number }
      ).id;
    expect(
      scope
        .listByAddress(idOf("acc-a"), "guest@outside.test")
        .map((e) => e.uid),
    ).toEqual([uid]);
    expect(scope.listByAddress(idOf("acc-b"), "guest@outside.test")).toEqual(
      [],
    );
    void b;

    const cancelled = await app.inject({
      method: "POST",
      url: `/api/calendar/accounts/acc-a/appointments/${encodeURIComponent(uid)}/cancel`,
      headers: { ...a.headers, ...SAME_SITE },
    });
    expect(cancelled.statusCode).toBe(200);
    expect(scope.listByAddress(idOf("acc-a"), "guest@outside.test")).toEqual(
      [],
    );
  });
});
