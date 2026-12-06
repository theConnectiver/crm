import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeCalendarApp } from "../../../../../server/test/calendar-helpers";
import { createCalendarApi } from "./calendarApi";
import { createEventActionsApi } from "./eventActionsApi";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>>;
let baseUrl: string;

beforeAll(async () => {
  ctx = await makeCalendarApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
});
afterAll(() => ctx.close());

const withHeaders = (headers: Record<string, string>) => ({
  baseUrl,
  fetchImpl: ((input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, {
      ...init,
      headers: {
        ...Object.fromEntries(new Headers(init?.headers)),
        ...headers,
      },
    })) as typeof fetch,
});

describe("event actions API against the real server", () => {
  it("removes a deleted event from the account's list", async () => {
    const id = ctx.server.seed("acc-a", {
      title: "To delete",
      start: "2026-12-10T09:00:00",
      duration: "PT30M",
      timeZone: "UTC",
      calendarIds: { "acc-a-cal": true },
    });
    const calendar = createCalendarApi(withHeaders(ctx.a.headers));
    const actions = createEventActionsApi(withHeaders(ctx.a.headers));
    const before = await calendar.listEventsBefore(
      "acc-a",
      "2027-01-01T00:00:00Z",
    );
    expect(before.map((e) => e.id)).toContain(id);

    await actions.deleteEvent("acc-a", id);

    const after = await calendar.listEventsBefore(
      "acc-a",
      "2027-01-01T00:00:00Z",
    );
    expect(after.map((e) => e.id)).not.toContain(id);
  });
});
