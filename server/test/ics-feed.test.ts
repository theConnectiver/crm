import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { buildIcs } from "../src/calendar/icsSerialize.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
async function setup() {
  ctx = await makeCalendarApp();
  return ctx;
}

type Who = { accountId: string; headers: Record<string, string> };
const feedUrl = (accountId: string) =>
  `/api/calendar/accounts/${accountId}/ics-feed`;

async function addEvent(
  app: Awaited<ReturnType<typeof setup>>["app"],
  who: Who,
  title: string,
) {
  const res = await app.inject({
    method: "POST",
    url: `/api/calendar/accounts/${who.accountId}/events`,
    headers: who.headers,
    payload: {
      calendarId: `${who.accountId}-cal`,
      title,
      start: "2026-12-01T09:00:00",
      duration: "PT1H",
      timeZone: "Europe/Paris",
    },
  });
  expect(res.statusCode).toBe(201);
}

async function subscribe(
  app: Awaited<ReturnType<typeof setup>>["app"],
  who: Who,
): Promise<string> {
  const res = await app.inject({
    method: "POST",
    url: feedUrl(who.accountId),
    headers: who.headers,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().path as string;
}

describe("ICS feed: serving", () => {
  it("serves the events of the token's user with no session, and no other user's events", async () => {
    const { app, a, b } = await setup();
    await addEvent(app, a, "Alice review");
    await addEvent(app, b, "Bob secret meeting");
    const path = await subscribe(app, a);

    const res = await app.inject({ url: path });

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/calendar; charset=utf-8");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.body).toContain("BEGIN:VCALENDAR");
    expect(res.body).toContain("SUMMARY:Alice review");
    expect(res.body).toContain("DTSTART;TZID=Europe/Paris:20261201T090000");
    expect(res.body).not.toContain("Bob secret meeting");
  });

  it.each([
    ["a wrong token", () => "/api/feeds/ics/ics_wrong-token/calendar.ics"],
    ["an empty-looking token", () => "/api/feeds/ics/x/calendar.ics"],
  ])("answers 404 for %s, without revealing anything", async (_, url) => {
    const { app, a } = await setup();
    await subscribe(app, a);
    const res = await app.inject({ url: url() });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain("BEGIN:VCALENDAR");
  });

  it("answers 404 once the token is revoked, and again after a new one replaces it", async () => {
    const { app, a } = await setup();
    const first = await subscribe(app, a);
    expect((await app.inject({ url: first })).statusCode).toBe(200);

    const revoked = await app.inject({
      method: "DELETE",
      url: feedUrl(a.accountId),
      headers: a.headers,
    });
    expect(revoked.statusCode).toBe(204);
    expect((await app.inject({ url: first })).statusCode).toBe(404);

    const second = await subscribe(app, a);
    const third = await subscribe(app, a);
    expect((await app.inject({ url: second })).statusCode).toBe(404);
    expect((await app.inject({ url: third })).statusCode).toBe(200);
  });

  it("answers 404 when the user is disabled", async () => {
    const { app, db, a } = await setup();
    const path = await subscribe(app, a);
    db.prepare(
      "update users set disabled_at = 1 where stalwart_account_id = ?",
    ).run(a.accountId);
    expect((await app.inject({ url: path })).statusCode).toBe(404);
  });

  it("ignores a session cookie: the token alone decides", async () => {
    const { app, a, b } = await setup();
    await subscribe(app, a);
    const res = await app.inject({
      url: "/api/feeds/ics/ics_wrong-token/calendar.ics",
      headers: b.headers,
    });
    expect(res.statusCode).toBe(404);
  });

  it("has no write route: only GET exists under /api/feeds, and a write is refused", async () => {
    const { app, a } = await setup();
    const path = await subscribe(app, a);
    const feedRoutes = app.routeTable.filter(({ url }) =>
      url.startsWith("/api/feeds/"),
    );
    expect(
      feedRoutes.filter((r) => r.method !== "HEAD").map((r) => r.method),
    ).toEqual(["GET"]);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      const res = await app.inject({ method, url: path, payload: {} });
      expect(res.statusCode, method).toBeGreaterThanOrEqual(400);
    }
  });

  it("uses the token policy only on the feed route", async () => {
    const { app } = await setup();
    const used = app.routeTable
      .filter(
        ({ method, config }) =>
          method !== "HEAD" && config?.policy === "ics-feed-token",
      )
      .map(({ method, url }) => `${method} ${url}`);
    expect(used).toEqual(["GET /api/feeds/ics/:token/calendar.ics"]);
  });
});

describe("ICS feed: token handling", () => {
  it("stores only a hash and never returns the token again", async () => {
    const { app, db, a } = await setup();
    const path = await subscribe(app, a);
    const token = path.split("/")[4]!;

    const rows = db.prepare("select * from ics_feed_tokens").all();
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(rows).toMatchObject([
      {
        account_id: a.accountId,
        token_hash: createHash("sha256").update(token).digest("hex"),
      },
    ]);
    const status = await app.inject({
      url: feedUrl(a.accountId),
      headers: a.headers,
    });
    expect(status.json()).toMatchObject({ active: true });
    expect(status.body).not.toContain(token);
  });

  it("keeps the token out of the logs", async () => {
    const { app, a, logs } = await setup();
    const path = await subscribe(app, a);
    const token = path.split("/")[4]!;
    await app.inject({ url: path });
    await app.inject({
      url: "/api/feeds/ics/ics_wrongwrongwrongwrongwrongwrong/calendar.ics",
    });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("")).not.toContain(token);
    expect(logs.join("")).not.toContain("ics_wrongwrong");
  });
});

describe("ICS feed: management access", () => {
  it("lets a user manage their own feed, refuses another user (403), lets the super-admin through, and requires a session (401)", async () => {
    const { app, a, b, root } = await setup();
    const call = (method: "GET" | "POST" | "DELETE", who: Who | undefined) =>
      app
        .inject({ method, url: feedUrl("acc-a"), headers: who?.headers })
        .then((r) => r.statusCode);
    expect(await call("GET", b)).toBe(403);
    expect(await call("POST", b)).toBe(403);
    expect(await call("DELETE", b)).toBe(403);
    expect(await call("GET", undefined)).toBe(401);
    expect(await call("POST", undefined)).toBe(401);
    expect(await call("DELETE", undefined)).toBe(401);
    expect(await call("GET", a)).toBe(200);
    expect(await call("POST", root)).toBe(201);
    expect(await call("DELETE", root)).toBe(204);
  });

  it("refuses an account that has no CRM user", async () => {
    const { app, root } = await setup();
    const res = await app.inject({
      method: "POST",
      url: feedUrl("acc-ghost"),
      headers: root.headers,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("buildIcs", () => {
  const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);

  it("escapes text, so a title cannot inject a line", () => {
    const out = buildIcs(
      [
        {
          id: "e1",
          start: "2026-12-01T09:00:00",
          title: "A, B; C\\D\nEND:VEVENT\r\nBEGIN:VEVENT",
        },
      ],
      NOW,
    );
    expect(out).toContain(
      "SUMMARY:A\\, B\\; C\\\\D\\nEND:VEVENT\\nBEGIN:VEVENT",
    );
    expect(out.match(/^BEGIN:VEVENT/gm)).toHaveLength(1);
  });

  it("folds lines to 75 octets with CRLF", () => {
    const out = buildIcs(
      [{ id: "e1", start: "2026-12-01T09:00:00", title: "é".repeat(100) }],
      NOW,
    );
    for (const line of out.split("\r\n")) {
      expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    }
    expect(out.endsWith("\r\n")).toBe(true);
    expect(out.replace(/\r\n /g, "")).toContain(`SUMMARY:${"é".repeat(100)}`);
  });

  it("writes all-day, UTC and floating starts, a duration, status and a recurrence rule", () => {
    const out = buildIcs(
      [
        {
          id: "d",
          start: "2026-12-25T00:00:00",
          showWithoutTime: true,
          title: "Holiday",
        },
        {
          id: "u",
          start: "2026-12-01T09:00:00",
          timeZone: "UTC",
          duration: "PT30M",
        },
        {
          id: "w",
          start: "2026-12-01T09:00:00",
          status: "cancelled",
          freeBusyStatus: "free",
          recurrenceRules: [
            {
              frequency: "weekly",
              interval: 2,
              count: 5,
              byDay: [{ day: "mo" }, { day: "fr", nthOfPeriod: 1 }],
            },
          ],
        },
      ],
      NOW,
    );
    expect(out).toContain("DTSTART;VALUE=DATE:20261225\r\nDURATION:P1D");
    expect(out).toContain("DTSTART:20261201T090000Z\r\nDURATION:PT30M");
    expect(out).toContain("DTSTART:20261201T090000\r\n");
    expect(out).toContain("STATUS:CANCELLED");
    expect(out).toContain("TRANSP:TRANSPARENT");
    expect(out).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=5;BYDAY=MO,1FR");
    expect(out).toContain("DTSTAMP:20261130T120000Z");
  });

  it("skips an event without id or valid start, and an unknown recurrence", () => {
    const out = buildIcs(
      [
        { start: "2026-12-01T09:00:00" },
        { id: "x", start: "tomorrow" },
        {
          id: "ok",
          start: "2026-12-01T09:00:00",
          recurrenceRules: [{ frequency: "sometimes" }],
        },
      ],
      NOW,
    );
    expect(out.match(/^BEGIN:VEVENT/gm)).toHaveLength(1);
    expect(out).not.toContain("RRULE");
  });
});
