import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CalendarEvent } from "../src/calendar/jmap.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { encodePayload, type PushPayload } from "../src/push/sender.ts";
import {
  createInvitationTrigger,
  createReminderTrigger,
  eventUrl,
} from "../src/push/triggers/calendar.ts";
import { createOverdueTrigger } from "../src/push/triggers/tasks.ts";
import type { CalendarReader } from "../src/push/triggers/types.ts";
import { tempDir } from "./helpers.ts";

type Sent = { userId: number; payload: PushPayload };

function setup() {
  const path = join(tempDir(), "crm.db");
  const db = openDatabase(path);
  migrate(db);
  const sent: Sent[] = [];
  const sender = {
    sendToUser: async (userId: number, payload: PushPayload) => {
      encodePayload(payload); // every payload must fit the 1 KB contract
      sent.push({ userId, payload });
      return { sent: 1, failed: 0 };
    },
  };
  return { db, path, sent, sender };
}

function addUser(db: Db, id: number, opts: { subscribed?: boolean } = {}) {
  db.prepare(
    "insert into users (id, stalwart_account_id, email, role, created_at) values (?, ?, ?, 'user', 0)",
  ).run(id, `acc-${id}`, `u${id}@example.test`);
  if (opts.subscribed ?? true) {
    db.prepare(
      "insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) values (?, ?, ?, 'k', 'a', '2026-01-01')",
    ).run(`s${id}`, id, `https://fcm.googleapis.com/${id}`);
  }
}

const event = (
  id: string,
  start: string,
  participants: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): CalendarEvent => ({
  id,
  title: "Point projet",
  start,
  timeZone: "Europe/Paris",
  duration: "PT1H",
  participants,
  ...extra,
});

const organizer = {
  o: { email: "boss@example.test", name: "Boss", roles: { owner: true } },
};
const attendee = (email: string) => ({
  a: { email, roles: { attendee: true } },
});

/** A fake JMAP calendar: honours after/before like CalendarEvent/query. */
function fakeCalendar(byAccount: Record<string, CalendarEvent[]>) {
  const calls: string[] = [];
  const reader: CalendarReader = {
    async listEvents(accountId, { after, before }) {
      calls.push(accountId);
      return (byAccount[accountId] ?? []).filter((e) => {
        const start = Date.parse(`${(e.start as string).slice(0, 19)}+01:00`);
        return (
          start < Date.parse(before) && start + 3_600_000 > Date.parse(after)
        );
      });
    },
  };
  return { reader, calls };
}

describe("reminder trigger", () => {
  // 2026-12-02 10:00 Paris (CET) = 09:00Z
  const evt = event("e1", "2026-12-02T10:00:00", {
    ...organizer,
    ...attendee("u1@example.test"),
  });

  it("sends once per event and user across repeated runs and a restart", async () => {
    const { db, path, sent, sender } = setup();
    addUser(db, 1);
    const { reader } = fakeCalendar({ "acc-1": [evt] });
    const make = (d: Db) =>
      createReminderTrigger({ db: d, sender, calendar: reader });

    await make(db).run(new Date("2026-12-02T08:49:00Z")); // 11 min before
    expect(sent).toHaveLength(0);
    await make(db).run(new Date("2026-12-02T08:50:00Z")); // 10 min before
    await make(db).run(new Date("2026-12-02T08:51:00Z"));
    db.close();
    const reopened = openDatabase(path); // restart: only the ledger survives
    await make(reopened).run(new Date("2026-12-02T08:52:00Z"));

    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.title).toBe("Rappel");
    expect(sent[0]!.payload.body).toBe("Point projet commence à 10 h 00");
    expect(sent[0]!.payload.url).toBe("/calendar?date=2026-12-02&event=e1");
    reopened.close();
  });

  it("sends nothing once the event has started", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    const { reader } = fakeCalendar({ "acc-1": [evt] });
    await createReminderTrigger({ db, sender, calendar: reader }).run(
      new Date("2026-12-02T09:01:00Z"),
    );
    expect(sent).toHaveLength(0);
  });

  it("retries on the next run when no device received it", async () => {
    const { db, sent } = setup();
    addUser(db, 1);
    const { reader } = fakeCalendar({ "acc-1": [evt] });
    let ok = false;
    const sender = {
      sendToUser: async (userId: number, payload: PushPayload) => {
        if (ok) sent.push({ userId, payload });
        return { sent: ok ? 1 : 0, failed: ok ? 0 : 1 };
      },
    };
    const trigger = createReminderTrigger({ db, sender, calendar: reader });
    await trigger.run(new Date("2026-12-02T08:55:00Z"));
    ok = true;
    await trigger.run(new Date("2026-12-02T08:56:00Z"));
    expect(sent).toHaveLength(1);
  });

  it("sends nothing when the reminder switch is off", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    db.prepare(
      "insert into push_prefs (user_id, reminder) values (1, 0)",
    ).run();
    const { reader, calls } = fakeCalendar({ "acc-1": [evt] });
    await createReminderTrigger({ db, sender, calendar: reader }).run(
      new Date("2026-12-02T08:55:00Z"),
    );
    expect(sent).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it("sends nothing for a disabled user or a user without a subscription", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    addUser(db, 2, { subscribed: false });
    db.prepare("update users set disabled_at = 1 where id = 1").run();
    const two = event("e2", "2026-12-02T10:00:00", attendee("u2@example.test"));
    const { reader } = fakeCalendar({ "acc-1": [evt], "acc-2": [two] });
    await createReminderTrigger({ db, sender, calendar: reader }).run(
      new Date("2026-12-02T08:55:00Z"),
    );
    expect(sent).toHaveLength(0);
  });

  it("reads summer start times on the CEST offset", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    // 2026-07-02 10:00 Paris (CEST) = 08:00Z
    const summer = event("e3", "2026-07-02T10:00:00", {
      ...organizer,
      ...attendee("u1@example.test"),
    });
    const calendar: CalendarReader = { listEvents: async () => [summer] };
    const trigger = createReminderTrigger({ db, sender, calendar });
    await trigger.run(new Date("2026-07-02T07:49:00Z"));
    expect(sent).toHaveLength(0);
    await trigger.run(new Date("2026-07-02T07:50:00Z"));
    expect(sent).toHaveLength(1);
  });
});

describe("invitation trigger", () => {
  const arrives = event("inv1", "2026-12-10T10:00:00", {
    ...organizer,
    ...attendee("u1@example.test"),
  });

  it("notifies an attendee once, only for events that arrive after the first pass", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    const events: CalendarEvent[] = [];
    const calendar: CalendarReader = { listEvents: async () => events };
    const trigger = createInvitationTrigger({ db, sender, calendar });
    const now = new Date("2026-12-02T08:00:00Z");

    await trigger.run(now); // first pass seeds
    events.push(arrives);
    await trigger.run(now);
    await trigger.run(now);

    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.title).toBe("Nouvelle invitation");
    expect(sent[0]!.payload.body).toBe("Boss vous invite : Point projet");
    expect(sent[0]!.payload.url).toBe("/calendar?date=2026-12-10&event=inv1");
  });

  it("does not replay events already on the calendar at the first pass", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    const calendar: CalendarReader = { listEvents: async () => [arrives] };
    await createInvitationTrigger({ db, sender, calendar }).run(new Date());
    expect(sent).toHaveLength(0);
  });

  it("ignores the organizer and a user who is not a participant", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    addUser(db, 2);
    addUser(db, 3);
    const mine = event("own", "2026-12-10T10:00:00", {
      o: { email: "u1@example.test", roles: { owner: true, attendee: true } },
      ...attendee("u2@example.test"),
    });
    const events: CalendarEvent[] = [];
    const calendar: CalendarReader = { listEvents: async () => events };
    const trigger = createInvitationTrigger({ db, sender, calendar });
    const now = new Date("2026-12-02T08:00:00Z");
    await trigger.run(now);
    events.push(mine);
    await trigger.run(now);

    expect(sent.map((s) => s.userId)).toEqual([2]); // not 1 (organizer), not 3
  });

  it("sends nothing when the invitation switch is off", async () => {
    const { db, sent, sender } = setup();
    addUser(db, 1);
    db.prepare(
      "insert into push_prefs (user_id, invitation) values (1, 0)",
    ).run();
    const events: CalendarEvent[] = [];
    const calendar: CalendarReader = { listEvents: async () => events };
    const trigger = createInvitationTrigger({ db, sender, calendar });
    await trigger.run(new Date());
    events.push(arrives);
    await trigger.run(new Date());
    expect(sent).toHaveLength(0);
  });

  it("falls back to the plain agenda when the event has no readable start", () => {
    expect(eventUrl({ id: "x" } as CalendarEvent)).toBe("/calendar");
  });

  it("encodes the event id and uses the written day of an all-day event", () => {
    const allDay = event(
      "a/b c",
      "2026-12-24T00:00:00",
      {},
      { showWithoutTime: true },
    );
    expect(eventUrl(allDay)).toBe("/calendar?date=2026-12-24&event=a%2Fb%20c");
  });
});

describe("overdue digest trigger", () => {
  const addTask = (db: Db, owner: number, due: string | null, done?: string) =>
    db
      .prepare(
        "insert into tasks (contact_id, text, due_date, done_date, owner_id) values (1, 't', ?, ?, ?)",
      )
      .run(due, done ?? null, owner);

  function withTasks() {
    const ctx = setup();
    addUser(ctx.db, 1);
    addUser(ctx.db, 2);
    ctx.db
      .prepare("insert into contact_refs (id, stalwart_id) values (1, 'c')")
      .run();
    return ctx;
  }

  it("counts only the user's own overdue, not-done tasks", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-11-30T00:00:00Z");
    addTask(db, 1, "2026-11-29T00:00:00Z");
    addTask(db, 1, "2026-11-28T00:00:00Z", "2026-11-29T00:00:00Z"); // done
    addTask(db, 1, "2026-12-20T00:00:00Z"); // not due yet
    addTask(db, 1, null); // no due date
    addTask(db, 2, "2026-11-30T00:00:00Z");
    await createOverdueTrigger({ db, sender }).run(
      new Date("2026-12-02T07:00:00Z"),
    );
    const mineCount = sent.find((s) => s.userId === 1)!.payload;
    expect(mineCount.body).toBe("Vous avez 2 tâches en retard.");
    expect(mineCount.url).toBe("/tasks");
    expect(sent.find((s) => s.userId === 2)!.payload.body).toBe(
      "Vous avez 1 tâche en retard.",
    );
  });

  it("does not count a task due on the current Paris day as overdue", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-12-02T00:00:00Z"); // 01:00 Paris, Dec 2
    addTask(db, 1, "2026-12-01T23:00:00Z"); // 00:00 Paris, Dec 2
    addTask(db, 1, "2026-11-30T23:00:00Z"); // 00:00 Paris, Dec 1: overdue
    await createOverdueTrigger({ db, sender }).run(
      new Date("2026-12-02T07:00:00Z"),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.body).toBe("Vous avez 1 tâche en retard.");
  });

  it("counts a task due the previous Paris day as overdue", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-12-01T00:00:00Z"); // 01:00 Paris, Dec 1
    addTask(db, 1, "2026-12-01T22:59:00Z"); // 23:59 Paris, Dec 1
    await createOverdueTrigger({ db, sender }).run(
      new Date("2026-12-02T07:00:00Z"),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.payload.body).toBe("Vous avez 2 tâches en retard.");
  });

  it("excludes a done task with a past due date", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-11-30T00:00:00Z", "2026-12-01T10:00:00Z");
    await createOverdueTrigger({ db, sender }).run(
      new Date("2026-12-02T07:00:00Z"),
    );
    expect(sent).toHaveLength(0);
  });

  it("sends nothing when nothing is overdue, and not later that day", async () => {
    const { db, sent, sender } = withTasks();
    const trigger = createOverdueTrigger({ db, sender });
    await trigger.run(new Date("2026-12-02T07:00:00Z"));
    addTask(db, 1, "2026-12-02T07:30:00Z"); // becomes overdue after the digest
    await trigger.run(new Date("2026-12-02T09:00:00Z"));
    expect(sent).toHaveLength(0);
  });

  it("sends once per user per day", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-11-30T00:00:00Z");
    const trigger = createOverdueTrigger({ db, sender });
    await trigger.run(new Date("2026-12-02T07:00:00Z"));
    await trigger.run(new Date("2026-12-02T07:01:00Z"));
    await trigger.run(new Date("2026-12-02T15:00:00Z"));
    expect(sent).toHaveLength(1);
    await trigger.run(new Date("2026-12-03T07:00:00Z")); // next day
    expect(sent).toHaveLength(2);
  });

  it("fires at 08:00 Paris in winter (07:00Z) and summer (06:00Z)", async () => {
    for (const [before, at] of [
      ["2026-01-15T06:59:00Z", "2026-01-15T07:00:00Z"],
      ["2026-07-15T05:59:00Z", "2026-07-15T06:00:00Z"],
      // the day after the late-March and late-October changes
      ["2026-03-30T05:59:00Z", "2026-03-30T06:00:00Z"],
      ["2026-10-26T06:59:00Z", "2026-10-26T07:00:00Z"],
    ] as const) {
      const { db, sent, sender } = withTasks();
      addTask(db, 1, "2025-01-01T00:00:00Z");
      const trigger = createOverdueTrigger({ db, sender });
      await trigger.run(new Date(before));
      expect(sent, before).toHaveLength(0);
      await trigger.run(new Date(at));
      expect(sent, at).toHaveLength(1);
    }
  });

  it("sends nothing when the overdue switch is off or the user is disabled", async () => {
    const { db, sent, sender } = withTasks();
    addTask(db, 1, "2026-11-30T00:00:00Z");
    addTask(db, 2, "2026-11-30T00:00:00Z");
    db.prepare("insert into push_prefs (user_id, overdue) values (1, 0)").run();
    db.prepare("update users set disabled_at = 1 where id = 2").run();
    await createOverdueTrigger({ db, sender }).run(
      new Date("2026-12-02T07:00:00Z"),
    );
    expect(sent).toHaveLength(0);
  });
});
