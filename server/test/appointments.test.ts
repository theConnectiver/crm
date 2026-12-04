import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
async function setup() {
  ctx = await makeCalendarApp();
  const { db } = ctx;
  const contactId = Number(
    db.prepare("insert into contact_refs (stalwart_id) values ('card-1')").run()
      .lastInsertRowid,
  );
  const dealId = Number(
    db
      .prepare("insert into deals (name, stage) values ('Big deal', 'won')")
      .run().lastInsertRowid,
  );
  return { ...ctx, contactId, dealId };
}

const base = (accountId: string) => `/api/calendar/accounts/${accountId}`;
const meeting = {
  title: "Kick-off",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  location: "Room 1",
  participants: [
    { email: "b@example.test", name: "Bea" },
    { email: "guest@outside.test" },
  ],
};
const links = (db: NonNullable<typeof ctx>["db"]) =>
  db.prepare("select * from appointments").all() as Record<string, unknown>[];

describe("appointments: creation (ADR-013)", () => {
  it("writes the event in the organizer's calendar with its participants and keeps a link", async () => {
    const { app, a, db, server, contactId, dealId } = await setup();

    const res = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: { ...meeting, contactId, dealId },
    });

    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created).toMatchObject({
      title: "Kick-off",
      status: "confirmed",
      organizer: "a@example.test",
      contactId,
      dealId,
      participants: [
        {
          email: "b@example.test",
          name: "Bea",
          status: "needs-action",
          internal: true,
        },
        {
          email: "guest@outside.test",
          name: null,
          status: "needs-action",
          internal: false,
        },
      ],
    });
    const ics = server.davEvent("acc-a", created.uid)!;
    expect(ics).toContain("ORGANIZER");
    expect(ics).toContain("mailto:b@example.test");
    expect(ics).toContain("mailto:guest@outside.test");
    expect(ics).toContain("SUMMARY:Kick-off");
    expect(links(db)).toEqual([
      expect.objectContaining({
        uid: created.uid,
        organizer_account_id: "acc-a",
        contact_id: contactId,
        deal_id: dealId,
      }),
    ]);
  });

  it("lets Stalwart invite the local participant and sends nothing itself", async () => {
    const { app, a, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: meeting,
    });

    const { uid } = res.json();
    expect(server.davInvitations).toEqual([
      { to: "b@example.test", uid, kind: "invite" },
    ]);
    expect(server.davEvent("acc-b", uid)).toContain("SUMMARY:Kick-off");
    // The outside address is not mailed by the CRM: no mail method is called.
    expect(server.externalAttendees).toEqual([
      { uid, email: "guest@outside.test" },
    ]);
    expect(server.calls("Email/set")).toEqual([]);
    expect(server.calls("EmailSubmission/set")).toEqual([]);
    expect(server.calls("CalendarEvent/set")).toEqual([]);
    expect(server.sentInvitations).toEqual([]);
  });

  it("invites each participant once, whatever the case, the repeats and the organizer", async () => {
    const { app, a, server } = await setup();

    const res = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: {
        ...meeting,
        participants: [
          { email: "b@example.test" },
          { email: "B@Example.test" },
          { email: "a@example.test" },
          { email: "guest@outside.test" },
          { email: "guest@outside.test" },
        ],
      },
    });

    expect(
      res.json().participants.map((p: { email: string }) => p.email),
    ).toEqual(["b@example.test", "guest@outside.test"]);
    const ics = server.davEvent("acc-a", res.json().uid)!;
    expect(ics.match(/ATTENDEE/g)).toHaveLength(3); // organizer + two guests
    expect(server.davInvitations).toHaveLength(1);
  });

  it("keeps text safe in the event: commas, line breaks and long lines survive a round trip", async () => {
    const { app, a, server } = await setup();
    const title = `Review; plan, "quotes" and a very long title ${"x".repeat(120)}`;

    const res = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: {
        ...meeting,
        title,
        description: "Line 1\nLine 2\r\nEND:VEVENT",
        participants: [{ email: "b@example.test", name: 'Bea "B", the host' }],
      },
    });
    const read = await app.inject({
      url: `${base("acc-a")}/appointments/${res.json().uid}`,
      headers: a.headers,
    });

    const written = server
      .davEvent("acc-a", res.json().uid)!
      .replace(/\r\n /g, "");
    expect(written).toContain("SUMMARY:Review\\; plan\\, ");
    expect(written).not.toContain("\r\nEND:VEVENT\r\nEND:VEVENT");
    expect(read.json()).toMatchObject({
      title,
      description: "Line 1\nLine 2\nEND:VEVENT",
      participants: [{ name: "Bea B, the host" }],
    });
  });

  it("refuses an unknown contact or deal and a bad time range without writing anything", async () => {
    const { app, a, db, server } = await setup();
    const url = `${base("acc-a")}/appointments`;

    const contact = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, contactId: 999 },
    });
    const deal = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, dealId: 999 },
    });
    const backwards = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, end: "2026-12-01T08:00:00Z" },
    });
    const extra = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, accountId: "acc-b" },
    });

    expect([contact, deal, backwards, extra].map((r) => r.statusCode)).toEqual([
      422, 422, 400, 400,
    ]);
    expect(links(db)).toEqual([]);
    expect(server.davRequests()).toEqual([]);
  });

  it("drops the link when Stalwart refuses the event, and keeps it when the answer never came", async () => {
    const { app, a, db, server } = await setup();
    const url = `${base("acc-a")}/appointments`;

    server.refuse("PUT", 400);
    const refused = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });
    expect(refused.statusCode).toBe(502);
    expect(links(db)).toEqual([]);

    server.refuse("PUT", 503);
    const unknown = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });
    expect(unknown.statusCode).toBe(502);
    // The event may exist: the link stays so it can still be found and cancelled.
    expect(links(db)).toHaveLength(1);
  });

  it("drops the link when the call fails before anything was written (401, network)", async () => {
    const { app, a, db, server } = await setup();
    const url = `${base("acc-a")}/appointments`;
    server.refuse("PUT", 401);
    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(links(db)).toEqual([]);
  });

  it("stops at the first 401 of the administration key and does not retry", async () => {
    ctx = await makeCalendarApp({ adminKey: "wrong-key-value-123456789" });
    const { app, a, server } = ctx;
    const url = `${base("acc-a")}/appointments`;

    const first = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });
    const second = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: meeting,
    });

    expect([first.statusCode, second.statusCode]).toEqual([503, 503]);
    expect(server.authFailures).toBe(1);
  });
});

describe("appointments: status, update and cancellation", () => {
  async function created() {
    const c = await setup();
    const res = await c.app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: c.a.headers,
      payload: { ...meeting, contactId: c.contactId },
    });
    return { ...c, uid: res.json().uid as string };
  }

  it("shows a participant's answer once Stalwart has recorded it", async () => {
    const { app, a, server, uid } = await created();
    server.reply("acc-a", uid, "b@example.test", "ACCEPTED");
    server.reply("acc-a", uid, "guest@outside.test", "DECLINED");

    const read = await app.inject({
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: a.headers,
    });

    expect(read.json().participants).toEqual([
      expect.objectContaining({ email: "b@example.test", status: "accepted" }),
      expect.objectContaining({
        email: "guest@outside.test",
        status: "declined",
      }),
    ]);
  });

  it("lists the appointments of a contact, soonest first, and ignores other contacts", async () => {
    const { app, a, contactId, uid } = await created();
    await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: {
        ...meeting,
        title: "Earlier",
        start: "2026-11-30T09:00:00Z",
        end: "2026-11-30T10:00:00Z",
        contactId,
      },
    });
    await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: { ...meeting, title: "Unlinked" },
    });

    const res = await app.inject({
      url: `${base("acc-a")}/appointments?contactId=${contactId}`,
      headers: a.headers,
    });

    expect(res.json().map((x: { title: string }) => x.title)).toEqual([
      "Earlier",
      "Kick-off",
    ]);
    expect(res.json()[1].uid).toBe(uid);
  });

  it("changes the time and the guests, keeping the answers already given", async () => {
    const { app, a, server, uid } = await created();
    server.reply("acc-a", uid, "b@example.test", "ACCEPTED");

    const res = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: a.headers,
      payload: {
        start: "2026-12-02T09:00:00Z",
        end: "2026-12-02T10:00:00Z",
        location: null,
        participants: [{ email: "b@example.test" }, { email: "c@new.test" }],
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      start: "2026-12-02T09:00:00Z",
      location: null,
      participants: [
        { email: "b@example.test", status: "accepted" },
        { email: "c@new.test", status: "needs-action" },
      ],
    });
    const ics = server.davEvent("acc-a", uid)!;
    expect(ics).toContain("SEQUENCE:1");
    expect(ics).not.toContain("guest@outside.test");
    expect(ics.match(/UID:/g)).toHaveLength(1);
  });

  it("refuses an update that ends before it starts, and one that was overtaken", async () => {
    const { app, a, server, uid } = await created();
    const url = `${base("acc-a")}/appointments/${uid}`;

    const backwards = await app.inject({
      method: "PATCH",
      url,
      headers: a.headers,
      payload: { end: "2026-12-01T08:00:00Z" },
    });
    server.refuse("PUT", 412);
    const overtaken = await app.inject({
      method: "PATCH",
      url,
      headers: a.headers,
      payload: { title: "Other" },
    });

    expect(backwards.statusCode).toBe(422);
    expect(overtaken.statusCode).toBe(409);
    expect(server.davEvent("acc-a", uid)).toContain("SUMMARY:Kick-off");
  });

  it("marks the event cancelled for the organizer and the participants", async () => {
    const { app, a, server, uid } = await created();

    const res = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments/${uid}/cancel`,
      headers: a.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("cancelled");
    expect(server.davEvent("acc-a", uid)).toContain("STATUS:CANCELLED");
    expect(server.davEvent("acc-b", uid)).toContain("STATUS:CANCELLED");
    expect(server.davInvitations.at(-1)).toEqual({
      to: "b@example.test",
      uid,
      kind: "cancel",
    });
    expect(server.calls("Email/set")).toEqual([]);
  });

  it("cancels once: a second cancel changes nothing, and a cancelled appointment cannot be edited", async () => {
    const { app, a, server, uid } = await created();
    const url = `${base("acc-a")}/appointments/${uid}`;
    await app.inject({
      method: "POST",
      url: `${url}/cancel`,
      headers: a.headers,
    });
    const puts = server.davRequests().filter((r) => r.method === "PUT").length;

    const again = await app.inject({
      method: "POST",
      url: `${url}/cancel`,
      headers: a.headers,
    });
    const edit = await app.inject({
      method: "PATCH",
      url,
      headers: a.headers,
      payload: { title: "Revived" },
    });

    expect(again.statusCode).toBe(200);
    expect(again.json().status).toBe("cancelled");
    expect(edit.statusCode).toBe(409);
    expect(server.davRequests().filter((r) => r.method === "PUT")).toHaveLength(
      puts,
    );
  });

  it("answers 404 when the event is gone from the calendar or the uid is unknown", async () => {
    const { app, a, db, uid } = await created();
    db.prepare(
      "update appointments set resource_href = '/dav/cal/a%40example.test/default/gone.ics'",
    ).run();

    const gone = await app.inject({
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: a.headers,
    });
    const unknown = await app.inject({
      url: `${base("acc-a")}/appointments/nope@crm`,
      headers: a.headers,
    });

    expect([gone.statusCode, unknown.statusCode]).toEqual([404, 404]);
  });

  it("does not hand one account's appointment to another, but the super-admin sees it", async () => {
    const { app, a, b, root, uid } = await created();

    // B names their own account with A's uid: the link is not theirs.
    const asB = await app.inject({
      url: `${base("acc-b")}/appointments/${uid}`,
      headers: b.headers,
    });
    const listB = await app.inject({
      url: `${base("acc-b")}/appointments`,
      headers: b.headers,
    });
    const asRoot = await app.inject({
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: root.headers,
    });

    expect(asB.statusCode).toBe(404);
    expect(listB.json()).toEqual([]);
    expect(asRoot.statusCode).toBe(200);
    expect(a.accountId).toBe("acc-a");
  });
});

describe("appointments: stored href guard", () => {
  it("answers 404 without any call when the stored href points at another account", async () => {
    const { app, a, db, server } = await setup();
    const made = await app.inject({
      method: "POST",
      url: `${base("acc-a")}/appointments`,
      headers: a.headers,
      payload: meeting,
    });
    const uid = made.json().uid as string;
    db.prepare(
      "update appointments set resource_href = '/dav/cal/b%40example.test/default/x.ics'",
    ).run();
    const before = server.davRequests().length;

    const get = await app.inject({
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: a.headers,
    });
    const put = await app.inject({
      method: "PATCH",
      url: `${base("acc-a")}/appointments/${uid}`,
      headers: a.headers,
      payload: { title: "x" },
    });

    expect([get.statusCode, put.statusCode]).toEqual([404, 404]);
    expect(server.davRequests()).toHaveLength(before);
  });
});

describe("appointments: OpenAPI (O20)", () => {
  it("describes every appointment route", async () => {
    const { app, a } = await setup();
    const res = await app.inject({ url: "/openapi.json", headers: a.headers });
    const paths = res.json().paths as Record<string, object>;
    const own = Object.keys(paths).filter(
      (p) => p.startsWith("/api/calendar/") && p.includes("/appointments"),
    );
    expect(own.sort()).toEqual([
      "/api/calendar/accounts/{accountId}/appointments",
      "/api/calendar/accounts/{accountId}/appointments/{uid}",
      "/api/calendar/accounts/{accountId}/appointments/{uid}/cancel",
    ]);
    expect(
      Object.keys(
        paths["/api/calendar/accounts/{accountId}/appointments"]!,
      ).sort(),
    ).toEqual(["get", "post"]);
  });
});
