import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFakeCalendarServer } from "../../../../../server/test/fixtures/jmap-calendar-server";
import { startTestServer } from "../../providers/http/testServer.node";
import { createAppointmentsApi } from "./appointmentsApi";

let server: Awaited<ReturnType<typeof startTestServer>>;
let calendar: Awaited<ReturnType<typeof startFakeCalendarServer>>;
let api: ReturnType<typeof createAppointmentsApi>;
let contactId: number;

beforeAll(async () => {
  calendar = await startFakeCalendarServer({
    accounts: ["acc-root", "acc-guest"],
    emails: {
      "acc-root": "admin@cosmohpi.com",
      "acc-guest": "guest@example.test",
    },
  });
  server = await startTestServer({
    stalwartAdmin: { url: calendar.origin, key: calendar.key },
  });
  server.seedUser("admin@cosmohpi.com", "super-admin", "acc-root");
  server.seedUser("guest@example.test", "user", "acc-guest");
  contactId = server.seedContact({ firstName: "Ada", lastName: "Lovelace" });
  server.logIn();
  api = createAppointmentsApi({
    baseUrl: server.baseUrl,
    fetchImpl: server.fetchImpl,
  });
});
afterAll(async () => {
  await server.close();
  await calendar.close();
});

describe("appointments API client against the real server", () => {
  it("creates an appointment linked to a contact, lists it, shows an answer and cancels it", async () => {
    const created = await api.create("acc-root", {
      title: "Intro call",
      start: "2026-12-03T09:00:00Z",
      end: "2026-12-03T09:30:00Z",
      participants: [{ email: "guest@example.test" }],
      contactId,
    });
    expect(created).toMatchObject({ status: "confirmed", contactId });
    expect(calendar.davEvent("acc-guest", created.uid)).toContain(
      "SUMMARY:Intro call",
    );

    calendar.reply("acc-root", created.uid, "guest@example.test", "ACCEPTED");
    const listed = await api.list("acc-root", { contactId });
    expect(listed.map((a) => a.uid)).toEqual([created.uid]);
    expect(listed[0]!.participants[0]).toMatchObject({
      email: "guest@example.test",
      status: "accepted",
    });

    const moved = await api.update("acc-root", created.uid, {
      end: "2026-12-03T10:00:00Z",
    });
    expect(moved.end).toBe("2026-12-03T10:00:00Z");

    const cancelled = await api.cancel("acc-root", created.uid);
    expect(cancelled.status).toBe("cancelled");
    expect((await api.get("acc-root", created.uid)).status).toBe("cancelled");
  });

  it("carries the server's refusal message on an invalid appointment", async () => {
    await expect(
      api.create("acc-root", {
        title: "Backwards",
        start: "2026-12-03T10:00:00Z",
        end: "2026-12-03T09:00:00Z",
        participants: [],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
