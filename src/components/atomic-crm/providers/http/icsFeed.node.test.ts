import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeCalendarApp } from "../../../../../server/test/calendar-helpers";
import { createIcsFeedApi } from "../../calendar/ics/icsFeedApi";
import { createHttpClient } from "./httpClient";

// The subscription client against the real server app and the JMAP calendar
// fixture: users `a` and `b` (accounts `acc-a`, `acc-b`).
let ctx: Awaited<ReturnType<typeof makeCalendarApp>>;
let baseUrl: string;

/** A browser of one user: same-origin, with that user's session cookie. */
const apiFor = (headers: Record<string, string>) =>
  createIcsFeedApi(
    createHttpClient({
      baseUrl,
      fetchImpl: (input, init) =>
        fetch(input, {
          ...init,
          headers: {
            ...Object.fromEntries(new Headers(init?.headers)),
            ...headers,
          },
        }),
    }),
  );

beforeAll(async () => {
  ctx = await makeCalendarApp();
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  baseUrl = `http://127.0.0.1:${(ctx.app.server.address() as AddressInfo).port}`;
  ctx.server.seed("acc-a", {
    title: "Alice review",
    start: "2026-12-01T09:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { "acc-a-cal": true },
  });
  ctx.server.seed("acc-b", {
    title: "Bob private",
    start: "2026-12-01T09:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { "acc-b-cal": true },
  });
});
afterAll(() => ctx.close());

describe("calendar subscription through the HTTP client", () => {
  it("creates the link, serves only the user's events with no session, then revokes it", async () => {
    const api = apiFor(ctx.a.headers);
    const { accountId } = await api.account();
    expect(accountId).toBe("acc-a");
    expect(await api.status(accountId)).toMatchObject({ active: false });

    const made = await api.create(accountId);
    expect(await api.status(accountId)).toMatchObject({ active: true });
    // A plain fetch carries no cookie: the token in the URL is the only credential.
    const feed = await fetch(`${baseUrl}${made.path}`);
    expect(feed.status).toBe(200);
    const body = await feed.text();
    expect(body).toContain("SUMMARY:Alice review");
    expect(body).not.toContain("Bob private");

    await api.revoke(accountId);
    expect((await fetch(`${baseUrl}${made.path}`)).status).toBe(404);
    expect(await api.status(accountId)).toMatchObject({ active: false });
  });

  it("refuses another user's feed with a 403", async () => {
    const api = apiFor(ctx.b.headers);
    await expect(api.create("acc-a")).rejects.toMatchObject({ status: 403 });
    await expect(api.status("acc-a")).rejects.toMatchObject({ status: 403 });
  });
});
