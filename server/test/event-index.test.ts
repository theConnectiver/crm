import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  authorizeCalendarIndexer,
  authorizeMailIndexer,
} from "../src/auth/guard.ts";
import { isMintedActor } from "../src/auth/actor.ts";
import { ENTITIES } from "../src/records/entities.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { eventScope, type EventRow } from "../src/calendar/eventIndex.ts";
import { purgeEventIndex } from "../src/calendar/eventIndexPurge.ts";
import {
  createAppointmentSink,
  createEventIndexWriter,
  parseEvent,
} from "../src/calendar/eventIndexSync.ts";
import { tempDir } from "./helpers.ts";

const open: Db[] = [];
afterEach(() => {
  while (open.length) open.pop()!.close();
});

function setup() {
  const db = openDatabase(join(tempDir(), "crm.db"));
  open.push(db);
  migrate(db);
  const user = (email: string) =>
    Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${email}`, email).lastInsertRowid,
    );
  const a = user("a@example.test");
  const b = user("b@example.test");
  const writer = createEventIndexWriter(db, authorizeCalendarIndexer());
  return { db, a, b, writer, scope: eventScope(db) };
}

const PAT = "pat@example.test";
const ev = (uid: string, extra: Partial<EventRow> = {}): EventRow => ({
  uid,
  jmapId: `j-${uid}`,
  start: 1000,
  end: 2000,
  title: `title ${uid}`,
  organizer: "me@example.test",
  attendees: ["me@example.test", PAT],
  ...extra,
});

describe("event index schema (migration 0028)", () => {
  it("applies after 0024 to 0027 on a database that already holds data", () => {
    const db = openDatabase(join(tempDir(), "old.db"));
    open.push(db);
    const dir = new URL("../migrations", import.meta.url).pathname;
    const all = readdirSync(dir)
      .filter((n) => n.endsWith(".sql"))
      .sort();
    const upTo27 = tempDir();
    for (const n of all.filter((f) => f < "0028")) {
      writeCopy(dir, upTo27, n);
    }
    migrate(db, upTo27);
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('acc-x', 'x@example.test', 'user', 0)",
    ).run();
    expect(migrate(db)).toEqual([all.find((n) => n.startsWith("0028"))]);
    expect(db.prepare("select count(*) as n from event_index").get()).toEqual({
      n: 0,
    });
  });

  it("holds metadata only: no description, location or body column", () => {
    const { db } = setup();
    const columns = [
      "event_index",
      "event_attendee",
      "event_index_state",
    ].flatMap((t) =>
      (db.prepare(`pragma table_info("${t}")`).all() as { name: string }[]).map(
        (c) => c.name,
      ),
    );
    expect(columns.join(" ")).not.toMatch(
      /description|location|body|preview|contact_id/,
    );
  });

  it("is not an entity, so no records route or export reaches it", () => {
    expect(Object.keys(ENTITIES).join(" ")).not.toMatch(
      /event_index|event_attendee/,
    );
  });

  it("clips the title to 200 characters and the database refuses longer", () => {
    const { db, a, scope } = setup();
    scope.upsertEvents(a, [ev("long", { title: "x".repeat(500) })]);
    expect(scope.getEvent(a, "long")!.title).toHaveLength(200);
    expect(() =>
      db
        .prepare(
          "insert into event_index (user_id, uid, start_at, end_at, title) values (?, 'raw', 1, 2, ?)",
        )
        .run(a, "y".repeat(201)),
    ).toThrow();
  });
});

function writeCopy(from: string, to: string, name: string) {
  writeFileSync(join(to, name), readFileSync(join(from, name)));
}

describe("eventScope isolation", () => {
  it("lookup by attendee address returns only the caller's events", () => {
    const { a, b, scope } = setup();
    scope.upsertEvents(a, [ev("a1")]);
    scope.upsertEvents(b, [ev("b1")]);
    expect(scope.listByAddress(a, PAT).map((e) => e.uid)).toEqual(["a1"]);
    expect(scope.listByAddress(b, PAT).map((e) => e.uid)).toEqual(["b1"]);
    expect(scope.getEvent(b, "a1")).toBeNull();
  });

  it("the same uid for two users stays two rows", () => {
    const { a, b, scope } = setup();
    scope.upsertEvents(a, [ev("same", { title: "A's" })]);
    scope.upsertEvents(b, [ev("same", { title: "B's" })]);
    expect(scope.getEvent(a, "same")!.title).toBe("A's");
    expect(scope.getEvent(b, "same")!.title).toBe("B's");
  });

  it("B deleting or purging cannot touch A's rows", () => {
    const { a, b, scope } = setup();
    scope.upsertEvents(a, [ev("a1")]);
    scope.deleteByUid(b, ["a1"]);
    scope.deleteByJmapId(b, ["j-a1"]);
    scope.purgeUser(b);
    expect(scope.getEvent(a, "a1")).not.toBeNull();
  });

  it("refuses a missing or invalid userId", () => {
    const { scope } = setup();
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => scope.listByAddress(bad, PAT)).toThrow(TypeError);
    }
  });
});

describe("event writer", () => {
  it("is idempotent by (user, uid): writing twice leaves one row", () => {
    const { db, a, scope } = setup();
    scope.upsertEvents(a, [ev("e1")]);
    scope.upsertEvents(a, [ev("e1")]);
    expect(db.prepare("select count(*) as n from event_index").get()).toEqual({
      n: 1,
    });
    expect(
      db.prepare("select count(*) as n from event_attendee").get(),
    ).toEqual({ n: 2 });
  });

  it("follows a changed attendee list and keeps the JMAP id an appointment does not know", () => {
    const { db, a, scope } = setup();
    scope.upsertEvents(a, [ev("e1")]);
    scope.upsertEvents(a, [
      ev("e1", { jmapId: null, attendees: ["new@example.test"] }),
    ]);
    expect(scope.listByAddress(a, PAT)).toEqual([]);
    expect(scope.listByAddress(a, "new@example.test")).toHaveLength(1);
    expect(
      (
        db.prepare("select jmap_id from event_index").get() as {
          jmap_id: string;
        }
      ).jmap_id,
    ).toBe("j-e1");
  });

  it("normalises attendee addresses like contact_addresses", () => {
    const e = parseEvent({
      id: "j1",
      uid: "u1",
      title: "T",
      start: "2026-12-10T10:00:00",
      duration: "PT1H",
      participants: {
        p1: { email: " Pat@Example.TEST ", roles: { owner: true } },
        p2: { sendTo: { imip: "mailto:Bob@Example.test" } },
      },
    });
    expect(e).toMatchObject({
      organizer: PAT,
      attendees: [PAT, "bob@example.test"],
      end: Date.parse("2026-12-10T11:00:00Z"),
    });
  });

  it("reads a zoned start as that zone's wall time", () => {
    const e = parseEvent({
      id: "j1",
      uid: "u1",
      title: "T",
      start: "2026-12-10T10:00:00",
      timeZone: "Europe/Paris",
      duration: "PT30M",
    });
    expect(e).toMatchObject({ start: Date.parse("2026-12-10T09:00:00Z") });
  });

  it("treats a cancelled event as to remove and an event without uid as unusable", () => {
    expect(
      parseEvent({ id: "j", uid: "u", status: "cancelled", start: "x" }),
    ).toBe("cancelled");
    expect(
      parseEvent({ id: "j", title: "T", start: "2026-12-10T10:00:00" }),
    ).toBeNull();
  });

  it("refuses an Actor that is not the calendar indexer", () => {
    const { db } = setup();
    expect(() =>
      createEventIndexWriter(db, authorizeMailIndexer() as never),
    ).toThrow(TypeError);
    expect(() => createEventIndexWriter(db, {} as never)).toThrow(TypeError);
  });
});

describe("appointments feed", () => {
  it("a saved appointment is findable by participant, a cancelled one disappears", () => {
    const { db, a, writer, scope } = setup();
    const sink = createAppointmentSink(db, writer);
    const appt = {
      uid: "appt-1@crm",
      title: "Kick-off",
      start: "2026-12-01T09:00:00Z",
      end: "2026-12-01T10:00:00Z",
      status: "confirmed",
      organizer: "a@example.test",
      participants: [{ email: "Guest@Outside.test" }],
    };
    sink.record("acc-a@example.test", appt);
    expect(
      scope.listByAddress(a, "guest@outside.test").map((e) => e.title),
    ).toEqual(["Kick-off"]);
    sink.record("acc-a@example.test", { ...appt, status: "cancelled" });
    expect(scope.listByAddress(a, "guest@outside.test")).toEqual([]);
  });

  it("an unknown account writes nothing and never throws", () => {
    const { db, writer } = setup();
    const sink = createAppointmentSink(db, writer);
    expect(() =>
      sink.record("nobody", {
        uid: "u",
        title: "t",
        start: "bad",
        end: "bad",
        status: "confirmed",
        organizer: "",
        participants: [],
      }),
    ).not.toThrow();
    expect(db.prepare("select count(*) as n from event_index").get()).toEqual({
      n: 0,
    });
  });
});

describe("purge", () => {
  it("removes every row of the user and only theirs", () => {
    const { db, a, b, scope } = setup();
    scope.upsertEvents(a, [ev("a1")]);
    scope.upsertEvents(b, [ev("b1")]);
    scope.setState(a, { cursor: "v1", reconciledAt: 1 }, 1);
    purgeEventIndex(db, a);
    expect(scope.getEvent(a, "a1")).toBeNull();
    expect(scope.getState(a)).toEqual({ cursor: null, reconciledAt: null });
    expect(scope.getEvent(b, "b1")).not.toBeNull();
    expect(
      db
        .prepare("select count(*) as n from event_attendee where user_id = ?")
        .get(a),
    ).toEqual({ n: 0 });
  });

  it("deleting the user row cascades to the index", () => {
    const { db, a, scope } = setup();
    scope.upsertEvents(a, [ev("a1")]);
    db.prepare("delete from users where id = ?").run(a);
    expect(db.prepare("select count(*) as n from event_index").get()).toEqual({
      n: 0,
    });
  });
});

describe("single choke point (source scan)", () => {
  const SRC = join(import.meta.dirname, "..", "src");
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const sources = walk(SRC).filter((f) => f.endsWith(".ts"));
  const matching = (re: RegExp) =>
    sources
      .filter((f) => re.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f).replaceAll("\\", "/"))
      .sort();

  it("only eventIndex.ts names the event_* tables", () => {
    expect(matching(/\bevent_(index|attendee|index_state)\b/)).toEqual([
      "calendar/eventIndex.ts",
    ]);
  });

  it("only files under calendar/ use authorizeCalendarIndexer", () => {
    expect(
      matching(/\bauthorizeCalendarIndexer\b/).filter(
        (f) => f !== "auth/guard.ts" && !f.startsWith("calendar/"),
      ),
    ).toEqual([]);
  });

  it("only the event index files import eventIndex.ts", () => {
    expect(matching(/from "(\.\.?\/)+(calendar\/)?eventIndex\.ts"/)).toEqual([
      "calendar/eventIndexPurge.ts",
      "calendar/eventIndexSync.ts",
      // HUB-6: the contact timeline reads through eventScope.
      "hub/timeline.ts",
    ]);
  });

  it("the calendar indexer Actor is minted by the guard and has no HTTP route", () => {
    expect(isMintedActor(authorizeCalendarIndexer())).toBe(true);
    expect(matching(/"calendar-indexer"/)).toEqual([
      "auth/guard.ts",
      "auth/policy.ts",
    ]);
  });

  it("the index code makes no outbound call and logs no title or address", () => {
    const files = [
      "calendar/eventIndex.ts",
      "calendar/eventIndexSync.ts",
      "calendar/eventIndexWiring.ts",
    ].map((f) => readFileSync(join(SRC, f), "utf8"));
    for (const text of files) {
      expect(text).not.toMatch(/\bfetch\(|https?:\/\/|node:(http|https|net)/);
    }
    expect(files.join("\n")).not.toMatch(/log\??\.\w+\([^)]*(title|address)/);
  });
});
