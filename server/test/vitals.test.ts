import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { p75, purgeExpiredVitals } from "../src/vitals/routes.ts";
import { makeBareApp } from "./helpers.ts";

const DAY = 24 * 60 * 60 * 1000;
const open: { app: FastifyInstance; db: Db }[] = [];

afterEach(async () => {
  while (open.length) {
    const { app, db } = open.pop()!;
    await app.close();
    db.close();
  }
});

const setup = async () => {
  const { app, db } = await makeBareApp();
  open.push({ app, db });
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    return {
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  return {
    app,
    db,
    a: addUser("a", "user"),
    root: addUser("root", "super-admin"),
  };
};

const batch = {
  screen: "/contacts/:id",
  metrics: [
    { name: "LCP", value: 3000 },
    { name: "CLS", value: 0.2 },
    { name: "INP", value: 120 },
  ],
};

describe("web vitals", () => {
  it("lets any signed-in user store a batch and only the super-admin read it", async () => {
    const { app, a, root } = await setup();
    const posted = await app.inject({
      method: "POST",
      url: "/api/vitals",
      headers: a.headers,
      payload: batch,
    });
    expect(posted.statusCode).toBe(200);
    expect(posted.json()).toEqual({ stored: 3 });

    const denied = await app.inject({
      method: "GET",
      url: "/api/admin/vitals",
      headers: a.headers,
    });
    expect(denied.statusCode).toBe(403);

    const read = await app.inject({
      method: "GET",
      url: "/api/admin/vitals",
      headers: root.headers,
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toEqual([
      {
        screen: "/contacts/:id",
        inp: 120,
        lcp: 3000,
        cls: 0.2,
        samples: 3,
      },
    ]);
  });

  it("refuses an anonymous write and a cross-site cookie write", async () => {
    const { app, a } = await setup();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/vitals",
          payload: batch,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/vitals",
          headers: { ...a.headers, "sec-fetch-site": "cross-site" },
          payload: batch,
        })
      ).statusCode,
    ).toBe(403);
  });

  it("rejects a full URL, a query string and an empty metric list", async () => {
    const { app, a } = await setup();
    for (const payload of [
      { ...batch, screen: "https://evil.example/phish" },
      { ...batch, screen: "/contacts?tab=deals" },
      { ...batch, screen: "contacts" },
      { ...batch, metrics: [] },
      { ...batch, metrics: [{ name: "LCP", value: -1 }] },
    ]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/vitals",
        headers: a.headers,
        payload,
      });
      expect(res.statusCode, JSON.stringify(payload.screen)).toBe(400);
    }
  });

  it("rejects an oversized body with 413", async () => {
    const { app, a } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/vitals",
      headers: { ...a.headers, "content-type": "application/json" },
      payload: JSON.stringify({
        screen: "/contacts/:id",
        metrics: [{ name: "LCP", value: 1, filler: "x".repeat(2_000_000) }],
      }),
    });
    expect(res.statusCode).toBe(413);
  });

  it("purges samples older than 30 days and reads only the last 7", async () => {
    const { app, db, a, root } = await setup();
    const insert = db.prepare(
      "insert into web_vitals (created_at, screen, metric, value) values (?, ?, ?, ?)",
    );
    insert.run(new Date(Date.now() - 31 * DAY).toISOString(), "/old", "LCP", 1);
    insert.run(
      new Date(Date.now() - 8 * DAY).toISOString(),
      "/eight-days",
      "LCP",
      2,
    );

    const posted = await app.inject({
      method: "POST",
      url: "/api/vitals",
      headers: a.headers,
      payload: batch,
    });
    expect(posted.statusCode).toBe(200);
    const screens = (
      db.prepare("select screen from web_vitals order by screen").all() as {
        screen: string;
      }[]
    ).map((row) => row.screen);
    // One row per metric of the batch (3), plus the 8-day-old row; /old is purged.
    expect(screens).toEqual([
      "/contacts/:id",
      "/contacts/:id",
      "/contacts/:id",
      "/eight-days",
    ]);

    const read = await app.inject({
      method: "GET",
      url: "/api/admin/vitals",
      headers: root.headers,
    });
    expect(read.json()).toEqual([
      expect.objectContaining({ screen: "/contacts/:id" }),
    ]);
  });

  it("computes the nearest-rank p75 and purges by retention", async () => {
    const { db } = await setup();
    expect(p75([])).toBe(0);
    expect(p75([100])).toBe(100);
    expect(p75([100, 200, 300, 1000])).toBe(300);
    db.prepare(
      "insert into web_vitals (created_at, screen, metric, value) values (?, ?, ?, ?)",
    ).run(new Date(Date.now() - 31 * DAY).toISOString(), "/old", "LCP", 1);
    expect(purgeExpiredVitals(db, Date.now())).toBe(1);
    expect(purgeExpiredVitals(db, Date.now())).toBe(0);
  });
});
