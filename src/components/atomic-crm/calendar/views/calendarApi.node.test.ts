import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeCalendarApp } from "../../../../../server/test/calendar-helpers";
import { createCalendarApi } from "./calendarApi";
import { expandEvent } from "./recurrence";
import { instantAt, parseDayKey } from "./zonedTime";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>>;
let baseUrl: string;

/** A browser of one user: same-origin, with that user's session cookie. */
const apiFor = (headers: Record<string, string>) =>
  createCalendarApi({
    baseUrl,
    fetchImpl: (input, init) =>
      fetch(input, {
        ...init,
        headers: {
          ...Object.fromEntries(new Headers(init?.headers)),
          ...headers,
        },
      }),
  });

beforeAll(async () => {
  ctx = await makeCalendarApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  for (let i = 0; i < 200; i++) {
    ctx.server.seed("acc-a", {
      title: `Event ${i}`,
      start: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}T09:00:00`,
      duration: "PT30M",
      timeZone: "UTC",
      calendarIds: { [i % 2 ? "acc-a-work" : "acc-a-cal"]: true },
    });
  }
  ctx.server.seed("acc-a", {
    title: "Weekly sync",
    start: "2026-11-02T14:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { "acc-a-cal": true },
    recurrenceRules: [{ "@type": "RecurrenceRule", frequency: "weekly" }],
  });
});
afterAll(() => ctx.close());

describe("calendar API client against the real server", () => {
  it("lists the accounts a user may open: their own, or all for the super-admin", async () => {
    expect(await apiFor(ctx.a.headers).listAccounts()).toEqual([
      { accountId: "acc-a", email: "a@example.test" },
    ]);
    const all = await apiFor(ctx.root.headers).listAccounts();
    expect(all.map((a) => a.accountId).sort()).toEqual([
      "acc-a",
      "acc-b",
      "acc-root",
    ]);
  });

  it("pages through all 200 events plus the series and expands the recurrence", async () => {
    const api = apiFor(ctx.a.headers);
    const calendars = await api.listCalendars("acc-a");
    expect(calendars.map((c) => c.id).sort()).toEqual([
      "acc-a-cal",
      "acc-a-work",
    ]);

    const events = await api.listEventsBefore("acc-a", "2027-01-01T00:00:00Z");
    expect(events).toHaveLength(201);

    const sync = events.find((e) => e.title === "Weekly sync")!;
    const day = (key: string) => instantAt(parseDayKey(key), "UTC");
    expect(
      expandEvent(sync, day("2026-12-01"), day("2027-01-01"), "UTC"),
    ).toHaveLength(4);
  });

  it("refuses another user's account with 403 and a signed-out browser with 401", async () => {
    await expect(
      apiFor(ctx.a.headers).listCalendars("acc-b"),
    ).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      apiFor({
        origin: ctx.a.headers.origin!,
        "sec-fetch-site": "same-origin",
      }).listAccounts(),
    ).rejects.toMatchObject({ status: 401 });
  });
});
