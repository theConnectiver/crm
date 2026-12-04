import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeCalendarApp, SAME_SITE } from "./calendar-helpers.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

const URL = "/api/search/messaging";

describe("global search: own mails", () => {
  let current:
    { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    await current?.server.close();
    current = undefined;
  });

  async function setup() {
    const accounts = defaultMailAccounts();
    for (let i = 0; i < 30; i++) {
      accounts["acc-a"]!.emails.push({
        id: `a-bulk-${i}`,
        mailboxIds: { "a-inbox": true },
        keywords: {},
        subject: `Bulk report ${i}`,
        receivedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        preview: "",
        blobId: "a-blob1",
      });
    }
    accounts["acc-a"]!.emails.push({
      id: "a-long",
      mailboxIds: { "a-inbox": true },
      keywords: {},
      subject: "alpha beta gamma delta epsilon zeta eta theta",
      receivedAt: "2026-11-24T10:00:00Z",
      preview: "",
      blobId: "a-blob1",
    });
    accounts["acc-a"]!.emails[0]!.from = [
      { name: "Zoe Martin", email: "zoe@example.test" },
    ];
    // B also has a mail that matches "quote": it must never reach A
    accounts["acc-b"]!.emails.push({
      id: "b-m2",
      mailboxIds: { "b-inbox": true },
      keywords: {},
      subject: "Quote for B",
      receivedAt: "2026-11-23T10:00:00Z",
      preview: "",
      blobId: "b-blob1",
    });
    const server = await startFakeMailServer({ accounts });
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db, server };
    const user = (n: string, role: "user" | "super-admin" = "user") => {
      const email = `${n}@example.test`;
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
      ).run(`acc-${n}`, email, role);
      return {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        ...SAME_SITE,
      };
    };
    const a = user("a");
    const b = user("b");
    const root = user("root", "super-admin");
    await app.ready();
    const search = (headers: Record<string, string>, query: string) =>
      app.inject({ url: `${URL}?${query}`, headers });
    return { a, b, root, search };
  }

  it("finds a mail by subject and returns its sender", async () => {
    const { a, search } = await setup();
    const res = await search(a, "q=quote");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.json().mails).toEqual([
      {
        id: "a-m1",
        subject: "Quote for A",
        from: { name: "Zoe Martin", email: "zoe@example.test" },
        receivedAt: "2026-11-20T10:00:00Z",
      },
    ]);
  });

  it("never returns another user's mail, not even to the super-admin", async () => {
    const { a, b, root, search } = await setup();
    const forA = JSON.stringify((await search(a, "q=quote")).json());
    expect(forA).not.toContain("Quote for B");
    const forB = (await search(b, "q=quote")).json();
    expect(forB.mails.map((m: { id: string }) => m.id)).toEqual(["b-m2"]);
    const forRoot = (await search(root, "q=quote")).json();
    expect(forRoot.mails).toEqual([]);
  });

  it("caps the mails at the limit and at the hard maximum", async () => {
    const { a, search } = await setup();
    expect((await search(a, "q=bulk")).json().mails).toHaveLength(5);
    expect((await search(a, "q=bulk&limit=12")).json().mails).toHaveLength(12);
    expect((await search(a, "q=bulk&limit=21")).statusCode).toBe(400);
  });

  it("rejects an invalid limit or a missing or oversized query", async () => {
    const { a, search } = await setup();
    expect((await search(a, "q=x&limit=0")).statusCode).toBe(400);
    expect((await search(a, "q=x&limit=abc")).statusCode).toBe(400);
    expect((await search(a, "")).statusCode).toBe(400);
    expect((await search(a, `q=${"a".repeat(201)}`)).statusCode).toBe(400);
  });

  it("uses only the first 8 words of a long query, as the CRM search does", async () => {
    const { a, search } = await setup();
    const eight = "alpha beta gamma delta epsilon zeta eta theta";
    const res = await search(
      a,
      `q=${encodeURIComponent(`${eight} nothing matches this`)}`,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json().mails.map((m: { id: string }) => m.id)).toEqual([
      "a-long",
    ]);
  });

  it("answers an empty result for a query without letters or digits", async () => {
    const { a, search } = await setup();
    const res = await search(a, `q=${encodeURIComponent("%_ --")}`);
    expect(res.json()).toEqual({ mails: [], events: [], unavailable: [] });
  });

  it("refuses a caller without a session", async () => {
    const { search } = await setup();
    expect((await search({}, "q=quote")).statusCode).toBe(401);
  });

  it("names the events as unavailable when the calendar cannot answer", async () => {
    const { a, search } = await setup();
    expect((await search(a, "q=quote")).json().unavailable).toEqual(["events"]);
  });
});

describe("global search: own events", () => {
  let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
  afterEach(async () => {
    await ctx?.close();
    ctx = undefined;
  });

  const create = (
    c: NonNullable<typeof ctx>,
    user: typeof c.a,
    calendarId: string,
    title: string,
    start: string,
    place?: string,
  ) =>
    c.app.inject({
      method: "POST",
      url: `/api/calendar/accounts/${user.accountId}/events`,
      headers: user.headers,
      payload: {
        calendarId,
        title,
        start,
        duration: "PT1H",
        timeZone: "Europe/Paris",
        ...(place ? { locations: { l1: { name: place } } } : {}),
      },
    });

  it("finds events by title and by place, and never another user's", async () => {
    ctx = await makeCalendarApp();
    await create(ctx, ctx.a, "acc-a-cal", "Kick-off", "2026-12-01T09:00:00");
    await create(
      ctx,
      ctx.a,
      "acc-a-cal",
      "Lunch",
      "2026-12-02T12:00:00",
      "Chez Marcel",
    );
    await create(ctx, ctx.b, "acc-b-cal", "Kick-off B", "2026-12-03T09:00:00");
    const find = (headers: Record<string, string>, q: string) =>
      ctx!.app.inject({ url: `${URL}?q=${encodeURIComponent(q)}`, headers });

    const byTitle = (await find(ctx.a.headers, "kick")).json().events;
    expect(byTitle).toHaveLength(1);
    expect(byTitle[0]).toMatchObject({
      title: "Kick-off",
      place: null,
      start: "2026-12-01T09:00:00",
    });
    const byPlace = (await find(ctx.a.headers, "marcel")).json().events;
    expect(byPlace[0]).toMatchObject({ title: "Lunch", place: "Chez Marcel" });
    const forB = (await find(ctx.b.headers, "kick")).json().events;
    expect(forB.map((e: { title: string }) => e.title)).toEqual(["Kick-off B"]);
    expect((await find(ctx.root.headers, "kick")).json().events).toEqual([]);
  });

  it("caps events at the limit, latest first", async () => {
    ctx = await makeCalendarApp();
    for (let day = 1; day <= 7; day++) {
      await create(
        ctx,
        ctx.a,
        "acc-a-cal",
        `Weekly ${day}`,
        `2026-12-0${day}T09:00:00`,
      );
    }
    const res = await ctx.app.inject({
      url: `${URL}?q=weekly&limit=3`,
      headers: ctx.a.headers,
    });
    expect(res.json().events.map((e: { title: string }) => e.title)).toEqual([
      "Weekly 7",
      "Weekly 6",
      "Weekly 5",
    ]);
  });
});
