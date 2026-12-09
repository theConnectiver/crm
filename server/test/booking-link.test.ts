import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { candidateSlots, freeSlots } from "../src/calendar/booking.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
const setup = async (options: Parameters<typeof makeCalendarApp>[0] = {}) =>
  (ctx = await makeCalendarApp(options));

const manage = (accountId: string) =>
  `/api/calendar/accounts/${accountId}/booking-link`;
const visitor = { name: "Camille Martin", email: "camille.martin@exemple.fr" };

async function createLink(
  c: Awaited<ReturnType<typeof setup>>,
  body: object = { title: "Intro call", durationMinutes: 30 },
) {
  const res = await c.app.inject({
    method: "POST",
    url: manage("acc-a"),
    headers: c.a.headers,
    payload: body,
  });
  expect(res.statusCode, res.body).toBe(201);
  const path = res.json().path as string;
  return { path, token: path.replace("/book/", "") };
}
const slotsOf = async (c: Awaited<ReturnType<typeof setup>>, token: string) => {
  const res = await c.app.inject({ url: `/api/booking/${token}` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().slots as { start: string; end: string }[];
};
const book = (
  c: Awaited<ReturnType<typeof setup>>,
  token: string,
  payload: object,
) =>
  c.app.inject({
    method: "POST",
    url: `/api/booking/${token}/book`,
    payload,
  });

describe("booking link: slots", () => {
  it("offers only weekday working-hour slots in the future, minus the busy ones", () => {
    const now = Date.parse("2026-12-09T08:00:00Z"); // Wednesday
    const all = candidateSlots(now, 60);
    expect(all.length).toBeGreaterThan(0);
    for (const s of all) {
      expect(Date.parse(s.start)).toBeGreaterThanOrEqual(now + 3_600_000);
      expect([0, 6]).not.toContain(new Date(s.start).getUTCDay());
    }
    const busy = [{ start: all[0]!.start, end: all[0]!.end }];
    expect(freeSlots(all, busy).map((s) => s.start)).not.toContain(
      all[0]!.start,
    );
    expect(freeSlots(all, busy)).toHaveLength(all.length - 1);
  });
});

describe("booking link: visitor flow", () => {
  it("books a free slot with no session, creating the event through CalDAV", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const [first] = await slotsOf(c, token);

    const booked = await book(c, token, { start: first!.start, ...visitor });

    expect(booked.statusCode, booked.body).toBe(201);
    expect(booked.json()).toEqual(first);
    const stored = c.db
      .prepare("select organizer_account_id as a from appointments")
      .all();
    expect(stored).toEqual([{ a: "acc-a" }]);
  });

  it("never makes the unverified visitor an attendee: name and email go in the description", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const [first] = await slotsOf(c, token);

    await book(c, token, { start: first!.start, ...visitor });

    const row = c.db.prepare("select uid from appointments").get() as {
      uid: string;
    };
    const written = c.server.davEvent("acc-a", row.uid)!.replace(/\r\n /g, "");
    expect(written).not.toMatch(/ATTENDEE[^\n]*camille/i);
    expect(written).toContain("camille.martin@exemple.fr");
    expect(written).toContain("Camille Martin");
    expect(c.server.sentInvitations).toEqual([]);
  });

  it("refuses a slot the owner has taken, and does not list it", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const [first] = await slotsOf(c, token);
    const taken = await c.app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/events",
      headers: c.a.headers,
      payload: {
        calendarId: "acc-a-cal",
        title: "Private",
        start: first!.start.replace(/\.000Z$/, ""),
        duration: "PT30M",
        timeZone: "UTC",
      },
    });
    expect(taken.statusCode, taken.body).toBe(201);

    expect(await slotsOf(c, token)).not.toContainEqual(first);
    const res = await book(c, token, { start: first!.start, ...visitor });
    expect(res.statusCode).toBe(409);
  });

  it("refuses a time that was never offered", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const res = await book(c, token, {
      start: "2020-01-06T09:00:00.000Z",
      ...visitor,
    });
    expect(res.statusCode).toBe(422);
  });

  it("validates the input", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const [first] = await slotsOf(c, token);
    for (const bad of [
      { start: first!.start, name: "", email: visitor.email },
      { start: first!.start, name: visitor.name, email: "not-an-email" },
      { start: "tomorrow", ...visitor },
      { start: first!.start, ...visitor, extra: 1 },
    ]) {
      expect((await book(c, token, bad)).statusCode).toBe(400);
    }
  });

  it("never exposes event titles or attendees of the owner", async () => {
    const c = await setup();
    await c.app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/events",
      headers: c.a.headers,
      payload: {
        calendarId: "acc-a-cal",
        title: "Secret board meeting",
        start: "2026-12-14T09:00:00",
        duration: "PT1H",
        timeZone: "Europe/Paris",
      },
    });
    const { token } = await createLink(c);
    const res = await c.app.inject({ url: `/api/booking/${token}` });
    expect(res.body).not.toContain("Secret");
    expect(Object.keys(res.json()).sort()).toEqual([
      "durationMinutes",
      "slots",
      "timeZone",
      "title",
    ]);
  });
});

describe("booking link: token", () => {
  it("is random, long, stored only as a hash", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    expect(token.length).toBeGreaterThanOrEqual(43); // 256 bits in base64url
    const rows = c.db.prepare("select * from booking_links").all();
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(JSON.stringify(rows)).toContain(
      createHash("sha256").update(token).digest("hex"),
    );
  });

  it("answers 404 for a wrong token, and stops working once revoked", async () => {
    const c = await setup();
    expect(
      (await c.app.inject({ url: "/api/booking/bk_wrong" })).statusCode,
    ).toBe(404);
    const { token } = await createLink(c);
    const [first] = await slotsOf(c, token);

    const revoked = await c.app.inject({
      method: "DELETE",
      url: manage("acc-a"),
      headers: c.a.headers,
    });
    expect(revoked.statusCode).toBe(204);
    expect(
      (await c.app.inject({ url: `/api/booking/${token}` })).statusCode,
    ).toBe(404);
    expect(
      (await book(c, token, { start: first!.start, ...visitor })).statusCode,
    ).toBe(404);
  });

  it("a new link replaces the previous one, and another user cannot manage it", async () => {
    const c = await setup();
    const one = await createLink(c);
    const two = await createLink(c);
    expect(
      (await c.app.inject({ url: `/api/booking/${one.token}` })).statusCode,
    ).toBe(404);
    expect(
      (await c.app.inject({ url: `/api/booking/${two.token}` })).statusCode,
    ).toBe(200);
    const other = await c.app.inject({
      method: "DELETE",
      url: manage("acc-a"),
      headers: c.b.headers,
    });
    expect(other.statusCode).toBe(403);
  });

  it("status never returns the token", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const res = await c.app.inject({
      url: manage("acc-a"),
      headers: c.a.headers,
    });
    expect(res.json()).toMatchObject({ active: true, title: "Intro call" });
    expect(res.body).not.toContain(token);
  });
});

describe("booking link: rate limit", () => {
  it("answers 429 to a visitor who books too often", async () => {
    const c = await setup();
    const { token } = await createLink(c);
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) {
      codes.push(
        (
          await book(c, token, {
            start: "2020-01-06T09:00:00.000Z",
            ...visitor,
          })
        ).statusCode,
      );
    }
    expect(codes).toContain(429);
  });
});
