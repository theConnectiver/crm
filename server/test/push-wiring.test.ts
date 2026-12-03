import { createECDH } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { createCalendarReader } from "../src/push/calendarReader.ts";
import type { PushPayload } from "../src/push/sender.ts";
import { buildPushScheduler } from "../src/push/wiring.ts";
import {
  startFakeCalendarServer,
  type FakeCalendarServer,
} from "./fixtures/jmap-calendar-server.ts";
import { testConfig } from "./helpers.ts";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
const VAPID = {
  VAPID_PUBLIC_KEY: ecdh.getPublicKey().toString("base64url"),
  VAPID_PRIVATE_KEY: ecdh.getPrivateKey().toString("base64url"),
  VAPID_SUBJECT: "mailto:ops@example.test",
};

let current:
  { app: FastifyInstance; db: Db; server: FakeCalendarServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

async function setup() {
  const server = await startFakeCalendarServer({
    accounts: ["acc-1", "acc-2"],
  });
  const config = testConfig({
    STALWART_INTERNAL_URL: server.origin,
    STALWART_ADMIN_KEY: server.key,
    ...VAPID,
  });
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({ config, db, logSink: () => {} });
  await app.ready();
  current = { app, db, server };
  return { db, server };
}

const attendeeOf = (email: string) => ({
  o: { email: "boss@example.test", roles: { owner: true } },
  a: { email, roles: { attendee: true } },
});

function addUser(db: Db, id: number) {
  db.prepare(
    "insert into users (id, stalwart_account_id, email, role, created_at) values (?, ?, ?, 'user', 0)",
  ).run(id, `acc-${id}`, `u${id}@example.test`);
  db.prepare(
    "insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at) values (?, ?, ?, 'k', 'a', '2026-01-01')",
  ).run(`s${id}`, id, `https://fcm.googleapis.com/${id}`);
}

describe("calendar reader over JMAP", () => {
  it("lists the events of one account only, within the window", async () => {
    const { server } = await setup();
    const base = { title: "T", duration: "PT1H", timeZone: "UTC" };
    server.seed("acc-1", {
      ...base,
      start: "2026-12-02T10:00:00",
      calendarIds: { "acc-1-cal": true },
    });
    server.seed("acc-1", {
      ...base,
      start: "2026-12-20T10:00:00",
      calendarIds: { "acc-1-cal": true },
    });
    server.seed("acc-2", {
      ...base,
      start: "2026-12-02T11:00:00",
      calendarIds: { "acc-2-cal": true },
    });

    const events = await createCalendarReader().listEvents("acc-1", {
      after: "2026-12-02T00:00:00Z",
      before: "2026-12-03T00:00:00Z",
    });

    expect(events.map((e) => e.start)).toEqual(["2026-12-02T10:00:00"]);
    const bodies = server.requests.map((r) => JSON.stringify(r.body)).join("");
    expect(bodies).not.toContain("acc-2");
  });
});

describe("buildPushScheduler", () => {
  function scheduler(db: Db, nowMs: number, log?: string[]) {
    const sent: PushPayload[] = [];
    const sender = {
      sendToUser: async (_id: number, p: PushPayload) => {
        sent.push(p);
        return { sent: 1, failed: 0 };
      },
    };
    return {
      sent,
      run: buildPushScheduler({
        db,
        sender: sender as never,
        now: () => nowMs,
        log: { warn: (m) => log?.push(m) },
      }),
    };
  }

  it("runs the reminder and the overdue digest for an eligible user at 08:00 Paris", async () => {
    const { db, server } = await setup();
    addUser(db, 1);
    db.prepare(
      "insert into contact_refs (id, stalwart_id) values (1, 'c')",
    ).run();
    db.prepare(
      "insert into tasks (contact_id, text, due_date, owner_id) values (1, 't', '2026-11-01T00:00:00Z', 1)",
    ).run();
    // 08:00 Paris (CET) = 07:00Z; the meeting is at 08:10Z, 10 minutes out in UTC terms
    server.seed("acc-1", {
      title: "Point projet",
      start: "2026-12-02T07:10:00",
      timeZone: "UTC",
      duration: "PT1H",
      calendarIds: { "acc-1-cal": true },
      participants: attendeeOf("u1@example.test"),
    });
    const { sent, run } = scheduler(db, Date.parse("2026-12-02T07:00:00Z"));
    await run.tick();
    const tags = sent.map((p) => p.tag);
    expect(tags).toContain("overdue-digest");
    expect(sent.some((p) => p.url?.startsWith("/calendar"))).toBe(true);
  });

  it("keeps the other triggers running when one throws", async () => {
    const { db, server } = await setup();
    addUser(db, 1);
    db.prepare(
      "insert into contact_refs (id, stalwart_id) values (1, 'c')",
    ).run();
    db.prepare(
      "insert into tasks (contact_id, text, due_date, owner_id) values (1, 't', '2026-11-01T00:00:00Z', 1)",
    ).run();
    // Every JMAP request fails: the calendar reader behind the invitation and
    // reminder triggers throws, and each trigger logs it for the user.
    server.fail(...Array(8).fill(500));
    const logs: string[] = [];
    const { sent, run } = scheduler(
      db,
      Date.parse("2026-12-02T07:00:00Z"),
      logs,
    );
    await run.tick();
    expect(
      logs.some((m) => m.includes("reminder check failed for user 1")),
    ).toBe(true);
    expect(sent.map((p) => p.tag)).toContain("overdue-digest");
  });
});
