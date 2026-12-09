import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const meeting = {
  title: "Kick-off",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  participants: [
    { email: "b@example.test", name: "Bea" },
    { email: "camille.martin@exemple.fr", name: "Camille Martin" },
  ],
};

async function create() {
  ctx = await makeCalendarApp();
  const res = await ctx.app.inject({
    method: "POST",
    url: "/api/calendar/accounts/acc-a/appointments",
    headers: ctx.a.headers,
    payload: meeting,
  });
  return { ...ctx, res, created: res.json() };
}
const decide = (c: NonNullable<typeof ctx>, id: number, to: string) =>
  c.app.inject({
    method: "POST",
    url: `/api/approvals/${id}/${to}`,
    headers: c.a.headers,
  });

describe("iMIP invitations to outside guests (CAL-3)", () => {
  it("holds the send in the approval queue and mails nothing before approval", async () => {
    const { res, created, server, db } = await create();

    expect(res.statusCode).toBe(201);
    expect(created.invitationHeld).toMatchObject({
      recipients: ["camille.martin@exemple.fr"],
    });
    expect(server.submissions).toEqual([]);
    expect(db.prepare("select count(*) n from imip_sends").get()).toEqual({
      n: 0,
    });
    const list = await ctx!.app.inject({
      method: "GET",
      url: "/api/approvals?status=pending",
      headers: ctx!.a.headers,
    });
    expect(list.json()).toEqual([
      expect.objectContaining({
        id: created.invitationHeld.pendingActionId,
        summary: expect.stringContaining("camille.martin@exemple.fr"),
      }),
    ]);
  });

  it("sends the REQUEST once after approval, and a second approval sends nothing more", async () => {
    const { created, server, db, a } = await create();
    const id = created.invitationHeld.pendingActionId as number;

    const first = await decide(ctx!, id, "approve");
    const again = await decide(ctx!, id, "approve");

    expect(first.json()).toMatchObject({ status: "executed" });
    expect(again.statusCode).toBe(409);
    expect(server.submissions).toEqual([
      { accountId: "acc-a", rcptTo: ["camille.martin@exemple.fr"] },
    ]);
    expect(
      db.prepare("select recipient, status from imip_sends").all(),
    ).toEqual([{ recipient: "camille.martin@exemple.fr", status: "sent" }]);
    expect(
      db
        .prepare("select actor from audit_log where entity = 'imip_sends'")
        .all(),
    ).toHaveLength(1);
    expect(a.email).toBe("a@example.test");
  });

  it("sends nothing when the owner refuses", async () => {
    const { created, server, db } = await create();

    const res = await decide(
      ctx!,
      created.invitationHeld.pendingActionId,
      "reject",
    );

    expect(res.json()).toMatchObject({ status: "rejected" });
    expect(server.submissions).toEqual([]);
    expect(db.prepare("select count(*) n from imip_sends").get()).toEqual({
      n: 0,
    });
  });

  it("does not let another user approve the held send", async () => {
    const { created, server } = await create();

    const res = await ctx!.app.inject({
      method: "POST",
      url: `/api/approvals/${created.invitationHeld.pendingActionId}/approve`,
      headers: ctx!.b.headers,
    });

    expect(res.statusCode).toBe(404);
    expect(server.submissions).toEqual([]);
  });

  it("holds nothing when every guest is hosted on the server", async () => {
    ctx = await makeCalendarApp();
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/calendar/accounts/acc-a/appointments",
      headers: ctx.a.headers,
      payload: { ...meeting, participants: [{ email: "b@example.test" }] },
    });
    expect(res.json().invitationHeld).toBeNull();
  });
});
