import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import {
  createNotificationStore,
  kindOfTag,
} from "../src/push/notifications.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db };
  const login = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      } as Record<string, string>,
    };
  };
  const a = login("a");
  const b = login("b");
  await app.ready();
  let t = 1000;
  const store = createNotificationStore(db, () => (t += 1000));
  return { app, store, a, b };
}

describe("notification center", () => {
  it("lists a user's items newest first with read state, marks one then all", async () => {
    const { app, store, a } = await setup();
    store.record(a.id, {
      title: "Validation requise",
      body: "Envoyer",
      url: "/approvals",
      tag: "approval-1",
    });
    store.record(a.id, {
      title: "Camille Martin",
      body: "Devis",
      url: "/mail",
      tag: "mail",
    });
    store.record(a.id, {
      title: "Rappel",
      body: "RDV",
      url: "/calendar",
      tag: "reminder-9",
    });

    const list = await app.inject({
      url: "/api/notifications",
      headers: a.headers,
    });
    const body = list.json();
    expect(body.unread).toBe(3);
    expect(body.items.map((i: { kind: string }) => i.kind)).toEqual([
      "reminder",
      "mail",
      "approval",
    ]);

    const one = await app.inject({
      method: "POST",
      url: `/api/notifications/${body.items[0].id}/read`,
      headers: a.headers,
    });
    expect(one.json().unread).toBe(2);
    expect(one.json().items[0].read).toBe(true);

    const all = await app.inject({
      method: "POST",
      url: "/api/notifications/read-all",
      headers: a.headers,
    });
    expect(all.json().unread).toBe(0);
  });

  it("never shows or lets another user mark someone else's items", async () => {
    const { app, store, a, b } = await setup();
    store.record(a.id, { title: "Secret", body: "x", url: "/", tag: "mail" });
    const aList = (
      await app.inject({ url: "/api/notifications", headers: a.headers })
    ).json();

    const bList = (
      await app.inject({ url: "/api/notifications", headers: b.headers })
    ).json();
    expect(bList.items).toEqual([]);

    const res = await app.inject({
      method: "POST",
      url: `/api/notifications/${aList.items[0].id}/read`,
      headers: b.headers,
    });
    expect(res.statusCode).toBe(404);
    await app.inject({
      method: "POST",
      url: "/api/notifications/read-all",
      headers: b.headers,
    });
    const still = (
      await app.inject({ url: "/api/notifications", headers: a.headers })
    ).json();
    expect(still.unread).toBe(1);
  });

  it("refuses an anonymous caller", async () => {
    const { app } = await setup();
    const res = await app.inject({ url: "/api/notifications" });
    expect(res.statusCode).toBe(401);
  });

  it("maps push tags to kinds and ignores the test push", async () => {
    expect(kindOfTag("approval-4")).toBe("approval");
    expect(kindOfTag("invitation-x")).toBe("reminder");
    expect(kindOfTag("overdue-digest")).toBe("reminder");
    const { store, a } = await setup();
    store.record(a.id, { title: "t", body: "b", url: "/", tag: "test" });
    expect(store.list(a.id, 10).items).toEqual([]);
  });
});
