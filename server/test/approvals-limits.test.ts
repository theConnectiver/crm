import { afterEach, describe, expect, it } from "vitest";
import { findSensitive } from "../src/approvals/sensitive.ts";
import { createApprovalStore } from "../src/approvals/store.ts";
import { makeContactsApp } from "./contacts-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeContactsApp>>;
const open: Ctx[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});
async function setup() {
  const ctx = await makeContactsApp();
  open.push(ctx);
  return ctx;
}
const holdDelete = async (ctx: Ctx, id: number) =>
  ctx.app.inject({
    method: "DELETE",
    url: `/api/contacts/${id}`,
    headers: ctx.tokenHeaders,
  });
const approve = (ctx: Ctx, id: number) =>
  ctx.app.inject({
    method: "POST",
    url: `/api/approvals/${id}/approve`,
    headers: ctx.root.headers,
  });

describe("approval queue limits", () => {
  it("refuses an approval after expiry with a French error and runs nothing", async () => {
    const ctx = await setup();
    const { id } = ctx.seedContact("Ada", "Lovelace", "ada@example.test");
    const held = (await holdDelete(ctx, id)).json();
    ctx.db
      .prepare("update pending_actions set expires_at = ? where id = ?")
      .run(Date.now() - 1, held.pendingActionId);

    const res = await approve(ctx, held.pendingActionId);

    expect(res.statusCode).toBe(409);
    expect(res.json().message).toContain("a expiré");
    expect(
      ctx.db.prepare("select 1 from contact_refs where id = ?").get(id),
    ).toBeDefined();
    const row = ctx.db
      .prepare("select status, replay_json from pending_actions where id = ?")
      .get(held.pendingActionId);
    expect(row).toEqual({ status: "expired", replay_json: null });
  });

  it("never approves an action whose deadline passed even if nothing swept it", async () => {
    const clock = { t: 1_000 };
    const ctx = await setup();
    const store = createApprovalStore(ctx.db, () => clock.t, {
      ttlMs: 500,
      maxPending: 20,
    });
    const action = store.create({
      requester: "token:1",
      principal: { kind: "token", id: 1, scope: "write", domains: null },
      userId: null,
      method: "DELETE",
      url: "/api/contacts/1",
      body: undefined,
      summary: "x",
      preview: undefined,
      risk: "high",
    });
    expect(action.expiresAt).toBe(new Date(1_500).toISOString());
    clock.t = 1_500;
    expect(store.decide(action.id, "approved", "me")).toBe(false);
    expect(store.find(action.id)?.status).toBe("expired");
  });

  it("refuses the 21st pending action of one key with a French message", async () => {
    const ctx = await setup();
    const { id } = ctx.seedContact("Ada", "Lovelace", "ada@example.test");
    for (let i = 0; i < 20; i++) {
      expect((await holdDelete(ctx, id)).statusCode).toBe(202);
    }
    const res = await holdDelete(ctx, id);
    expect(res.statusCode).toBe(429);
    expect(res.json().message).toContain("Trop d'actions en attente");
    expect(
      ctx.db.prepare("select count(*) as n from pending_actions").get(),
    ).toEqual({ n: 20 });
  });

  it("frees a slot once a pending action is rejected", async () => {
    const ctx = await setup();
    const { id } = ctx.seedContact("Ada", "Lovelace", "ada@example.test");
    const first = (await holdDelete(ctx, id)).json();
    for (let i = 1; i < 20; i++) await holdDelete(ctx, id);
    await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${first.pendingActionId}/reject`,
      headers: ctx.root.headers,
    });
    expect((await holdDelete(ctx, id)).statusCode).toBe(202);
  });

  it("labels each action with the risk of its type", async () => {
    const ctx = await setup();
    const { id } = ctx.seedContact("Ada", "Lovelace", "ada@example.test");
    await holdDelete(ctx, id);
    const list = (
      await ctx.app.inject({
        method: "GET",
        url: "/api/approvals",
        headers: ctx.root.headers,
      })
    ).json() as { risk: string }[];
    expect(list[0]!.risk).toBe("high");
    expect(findSensitive("POST", "/api/contacts/:id/messages", {})?.risk).toBe(
      "high",
    );
    expect(findSensitive("POST", "/api/undo/:auditId", {})?.risk).toBe(
      "medium",
    );
    expect(findSensitive("POST", "/api/admin/x", {})?.risk).toBe("high");
  });
});
