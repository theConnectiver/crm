import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registerApprovalGate } from "../src/approvals/gate.ts";
import { REDACTED, redact, redactText } from "../src/approvals/redact.ts";
import { makeContactsApp } from "./contacts-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeContactsApp>>;
const open: Ctx[] = [];
afterEach(async () => {
  while (open.length) await open.pop()!.close();
});

const tokenPrincipal = { kind: "token", id: 1, scope: "write", domains: null };
const hold = (ctx: Ctx, userId: number | null, body: unknown) =>
  ctx.app.approvals.store.create({
    requester: "token:1",
    principal: tokenPrincipal as never,
    userId,
    method: "POST",
    url: "/api/admin/accounts/x/password",
    body,
    summary: "Modifier l'administration",
    preview: undefined,
    risk: "high",
  });
const rowOf = (ctx: Ctx, id: number) =>
  ctx.db.prepare("select * from pending_actions where id = ?").get(id) as {
    body_json: string | null;
    replay_json: string | null;
    result_body: string | null;
  };

describe("redaction of stored secrets", () => {
  it("replaces secret-looking fields at any depth and keeps the rest", () => {
    expect(
      redact({
        name: "ada",
        password: "hunter2",
        nested: [{ apiKey: "k", token: "t", keyword: "ok" }],
      }),
    ).toEqual({
      name: "ada",
      password: REDACTED,
      nested: [{ apiKey: REDACTED, token: REDACTED, keyword: "ok" }],
    });
    expect(redactText('{"token":"secret"}')).toEqual({
      text: `{"token":"${REDACTED}"}`,
      changed: true,
    });
  });

  it("never returns the password of a held request, yet replays the real one once approved", async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const root = ctx.db
      .prepare("select id from users where role = 'super-admin'")
      .get() as { id: number };
    const action = hold(ctx, root.id, { password: "hunter2-hunter2" });
    const shown = await ctx.app.inject({
      method: "GET",
      url: `/api/approvals/${action.id}`,
      headers: ctx.root.headers,
    });
    expect(shown.statusCode).toBe(200);
    expect(shown.body).not.toContain("hunter2");
    expect(shown.json().body).toEqual({ password: REDACTED });
    expect(ctx.app.approvals.store.decide(action.id, "approved", "root")).toBe(
      true,
    );
    expect(ctx.app.approvals.store.replayBodyOf(action.id)).toBe(
      '{"password":"hunter2-hunter2"}',
    );
    ctx.app.approvals.store.finish(action.id, 200, '{"ok":true}');
    expect(rowOf(ctx, action.id).replay_json).toBeNull();
    expect(ctx.app.approvals.store.replayBodyOf(action.id)).toBeNull();
  });

  it("stores a redacted result and drops the replay body of a rejected action", async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const done = hold(ctx, null, { password: "pw-pw-pw-pw" });
    ctx.app.approvals.store.decide(done.id, "approved", "root");
    ctx.app.approvals.store.finish(
      done.id,
      201,
      '{"id":1,"token":"crm_secret"}',
    );
    expect(rowOf(ctx, done.id).result_body).not.toContain("crm_secret");
    expect(rowOf(ctx, done.id).body_json).not.toContain("pw-pw");
    const no = hold(ctx, null, { password: "pw-pw-pw-pw" });
    ctx.app.approvals.store.decide(no.id, "rejected", "root");
    expect(rowOf(ctx, no.id).replay_json).toBeNull();
  });

  it("shows a pending action to the user it belongs to, not to the super-admin", async () => {
    const ctx = await makeContactsApp();
    open.push(ctx);
    const a = ctx.db
      .prepare("select id from users where role = 'user' order by id")
      .get() as { id: number };
    const action = hold(ctx, a.id, { x: 1 });
    const get = (headers: Record<string, string>) =>
      ctx.app.inject({
        method: "GET",
        url: `/api/approvals/${action.id}`,
        headers,
      });
    expect((await get(ctx.root.headers)).statusCode).toBe(404);
    expect((await get(ctx.a.headers)).statusCode).toBe(200);
  });
});

describe("idempotency cache", () => {
  it("does not cache a secret: the replayed answer carries the marker instead", async () => {
    const app = Fastify();
    app.decorate("tokens", { verify: () => undefined } as never);
    app.decorate("oauth", { verifyAccess: () => undefined } as never);
    app.addHook("onRequest", async (request) => {
      request.principal = {
        kind: "token",
        id: 7,
        scope: "write",
        domains: null,
      } as never;
    });
    const ctx = await makeContactsApp();
    open.push(ctx);
    const { db } = ctx;
    registerApprovalGate(app, { db, now: () => Date.now() });
    app.post("/make", async () => ({ id: 1, token: "crm_topsecret" }));
    await app.ready();
    const send = () =>
      app.inject({
        method: "POST",
        url: "/make",
        headers: { authorization: "Bearer x", "idempotency-key": "k1" },
        payload: {},
      });
    const first = await send();
    expect(first.json().token).toBe("crm_topsecret");
    const stored = db
      .prepare("select response_body from idempotency_keys")
      .get() as { response_body: string };
    expect(stored.response_body).not.toContain("crm_topsecret");
    const again = await send();
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.headers["idempotent-secret-redacted"]).toBe("true");
    expect(again.body).not.toContain("crm_topsecret");
    await app.close();
  });
});
