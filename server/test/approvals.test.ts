import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { IDEMPOTENCY_RUNNING_TIMEOUT_MS } from "../src/approvals/gate.ts";
import { findSensitive } from "../src/approvals/sensitive.ts";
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
const company = async (ctx: Ctx, name = "Acme") =>
  (
    await ctx.app.inject({
      method: "POST",
      url: "/api/companies",
      headers: ctx.root.headers,
      payload: { name },
    })
  ).json() as { id: number; name: string };
const exists = (ctx: Ctx, id: number) =>
  ctx.db.prepare("select 1 from companies where id = ?").get(id) !== undefined;

describe("approval queue", () => {
  it("holds a Bearer DELETE of a contact: 202, nothing deleted, snapshot in the preview", async () => {
    const ctx = await setup();
    const { id } = ctx.seedContact("Ada", "Lovelace", "ada@example.test");
    const res = await ctx.app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: ctx.tokenHeaders,
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: "pending" });
    expect(
      ctx.db.prepare("select 1 from contact_refs where id = ?").get(id),
    ).toBeDefined();
    const action = (
      await ctx.app.inject({
        method: "GET",
        url: `/api/approvals/${res.json().pendingActionId}`,
        headers: ctx.tokenHeaders,
      })
    ).json();
    expect(action.summary).toBe(`Supprimer le contact n° ${id}`);
    expect(action.preview.records[0].record.first_name).toBe("Ada");
  });

  it("lists a held contact delete and a held company delete in the owner's queue, in French", async () => {
    const ctx = await setup();
    const { id: contactId } = ctx.seedContact(
      "Camille",
      "Martin",
      "camille.martin@exemple.fr",
    );
    const { id: companyId } = await company(ctx);
    for (const url of [
      `/api/contacts/${contactId}`,
      `/api/companies/${companyId}`,
    ]) {
      const held = await ctx.app.inject({
        method: "DELETE",
        url,
        headers: ctx.tokenHeaders,
      });
      expect(held.statusCode).toBe(202);
    }
    const list = (
      await ctx.app.inject({
        method: "GET",
        url: "/api/approvals?status=pending",
        headers: ctx.root.headers,
      })
    ).json() as { summary: string }[];
    expect(list.map((a) => a.summary).sort()).toEqual(
      [
        `Supprimer le contact n° ${contactId}`,
        `Supprimer l'entreprise n° ${companyId}`,
      ].sort(),
    );
  });

  it("approve runs the held delete as the requester and audits both steps", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.tokenHeaders,
    });
    expect(held.statusCode).toBe(202);
    expect(exists(ctx, id)).toBe(true);

    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "executed", resultStatus: 200 });
    expect(exists(ctx, id)).toBe(false);
    const audit = ctx.db
      .prepare(
        "select actor, action, entity from audit_log where entity in ('companies','pending_actions') order by id",
      )
      .all() as { actor: string; action: string; entity: string }[];
    expect(
      audit.some(
        (a) =>
          a.entity === "companies" &&
          a.action === "delete" &&
          a.actor.startsWith("token:"),
      ),
    ).toBe(true);
    expect(audit.filter((a) => a.entity === "pending_actions").length).toBe(2);
    // Decided once only.
    const again = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(again.statusCode).toBe(409);
  });

  it("refuses to replay for an API key revoked before the approval", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.tokenHeaders,
    });
    expect(held.statusCode).toBe(202);
    const key = ctx.db
      .prepare("select id from api_tokens where revoked_at is null")
      .get() as { id: number };
    expect(ctx.app.tokens.revoke(key.id)).toBe(true);
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(res.json()).toMatchObject({ status: "failed", resultStatus: 401 });
    expect(exists(ctx, id)).toBe(true);
  });

  it("reject leaves the record untouched", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.tokenHeaders,
    });
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/reject`,
      headers: ctx.root.headers,
    });
    expect(res.json().status).toBe("rejected");
    expect(exists(ctx, id)).toBe(true);
  });

  it("never intercepts a session request", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const res = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(exists(ctx, id)).toBe(false);
  });

  it("holds a Bearer contact merge", async () => {
    const ctx = await setup();
    const a = ctx.seedContact("A", "One", "a1@example.test");
    const b = ctx.seedContact("B", "Two", "b2@example.test");
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/contacts/merge",
      headers: ctx.tokenHeaders,
      payload: { loser_id: a.id, winner_id: b.id },
    });
    expect(res.statusCode).toBe(202);
    expect(
      ctx.db.prepare("select 1 from contact_refs where id = ?").get(a.id),
    ).toBeDefined();
  });

  it("lists the sensitive routes: mail send, invitation replies, admin writes", () => {
    const hit = (m: string, p: string, body: unknown = {}) =>
      findSensitive(m, p, body);
    expect(
      hit("POST", "/api/mail/accounts/:accountId/send")?.summary({
        params: {},
        body: { to: [{ email: "x@y.z" }], subject: "Hello" },
      }),
    ).toBe("Envoyer un mail à x@y.z : Hello");
    expect(hit("POST", "/api/contacts/:id/messages")).toBeDefined();
    expect(
      hit("POST", "/api/calendar/accounts/:accountId/events/:eventId/reply"),
    ).toBeDefined();
    expect(
      hit(
        "POST",
        "/api/mail/accounts/:accountId/messages/:messageId/invitation/answer",
      ),
    ).toBeDefined();
    expect(hit("PATCH", "/api/admin/domains/:id")).toBeDefined();
    expect(
      hit("POST", "/api/mail/accounts/:accountId/messages/actions", {
        action: "destroy",
        ids: ["1"],
      }),
    ).toBeDefined();
    expect(
      hit("POST", "/api/mail/accounts/:accountId/messages/actions", {
        action: "markRead",
        ids: ["1"],
      }),
    ).toBeUndefined();
    expect(hit("POST", "/api/companies")).toBeUndefined();
    expect(hit("GET", "/api/admin/domains")).toBeUndefined();
  });

  it("another user cannot see or approve the action; the requesting key can read it", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const held = await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.tokenHeaders,
    });
    const actionId = held.json().pendingActionId;
    const other = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${actionId}/approve`,
      headers: ctx.a.headers,
    });
    expect(other.statusCode).toBe(404);
    expect(exists(ctx, id)).toBe(true);
    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/approvals?status=pending",
      headers: ctx.a.headers,
    });
    expect(list.json()).toEqual([]);
    const own = await ctx.app.inject({
      method: "GET",
      url: "/api/approvals?status=pending",
      headers: ctx.tokenHeaders,
    });
    expect(own.json()).toHaveLength(1);
    const viaToken = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${actionId}/approve`,
      headers: ctx.tokenHeaders,
    });
    expect(viaToken.statusCode).toBe(401);
  });
});

describe("idempotency", () => {
  it("returns the stored response for the same key and request", async () => {
    const ctx = await setup();
    const send = () =>
      ctx.app.inject({
        method: "POST",
        url: "/api/companies",
        headers: { ...ctx.tokenHeaders, "idempotency-key": "k-1" },
        payload: { name: "Once" },
      });
    const first = await send();
    const second = await send();
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    expect(second.json()).toEqual(first.json());
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(ctx.db.prepare("select count(*) as n from companies").get()).toEqual(
      { n: 1 },
    );
  });

  it("answers 422 when the key comes back with a different request", async () => {
    const ctx = await setup();
    const headers = { ...ctx.tokenHeaders, "idempotency-key": "k-2" };
    await ctx.app.inject({
      method: "POST",
      url: "/api/companies",
      headers,
      payload: { name: "A" },
    });
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/companies",
      headers,
      payload: { name: "B" },
    });
    expect(res.statusCode).toBe(422);
    expect(ctx.db.prepare("select count(*) as n from companies").get()).toEqual(
      { n: 1 },
    );
  });

  it("returns the same pending action when a held request is retried", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const send = () =>
      ctx.app.inject({
        method: "DELETE",
        url: `/api/companies/${id}`,
        headers: { ...ctx.tokenHeaders, "idempotency-key": "k-3" },
      });
    const first = await send();
    const second = await send();
    expect(second.json().pendingActionId).toBe(first.json().pendingActionId);
    expect(
      ctx.db.prepare("select count(*) as n from pending_actions").get(),
    ).toEqual({ n: 1 });
  });

  describe("a key stuck in running", () => {
    const post = (ctx: Ctx, key: string) =>
      ctx.app.inject({
        method: "POST",
        url: "/api/companies",
        headers: { ...ctx.tokenHeaders, "idempotency-key": key },
        payload: { name: "Stuck" },
      });
    const hashOf = (_ctx: Ctx, _key: string) =>
      createHash("sha256")
        .update(`POST\n/api/companies\n${JSON.stringify({ name: "Stuck" })}`)
        .digest("hex");
    const seedRunning = async (ctx: Ctx, key: string, ageMs: number) => {
      // A probe request reveals the stored requester name of the test token.
      await ctx.app.inject({
        method: "POST",
        url: "/api/companies",
        headers: { ...ctx.tokenHeaders, "idempotency-key": "probe" },
        payload: { name: "Probe" },
      });
      const { requester } = ctx.db
        .prepare(
          "select requester from idempotency_keys where idem_key = 'probe'",
        )
        .get() as { requester: string };
      ctx.db.prepare("delete from companies").run();
      ctx.db
        .prepare(
          "insert into idempotency_keys (requester, idem_key, request_hash, created_at) values (?, ?, ?, ?)",
        )
        .run(requester, key, hashOf(ctx, key), Date.now() - ageMs);
    };

    it("answers 409 while the first request is still within the timeout", async () => {
      const ctx = await setup();
      await seedRunning(ctx, "live", IDEMPOTENCY_RUNNING_TIMEOUT_MS - 10_000);
      expect((await post(ctx, "live")).statusCode).toBe(409);
      expect(
        ctx.db.prepare("select count(*) as n from companies").get(),
      ).toEqual({ n: 0 });
    });

    it("runs the request once when the key has been running longer than the timeout", async () => {
      const ctx = await setup();
      await seedRunning(ctx, "stale", IDEMPOTENCY_RUNNING_TIMEOUT_MS + 1_000);
      const first = await post(ctx, "stale");
      const second = await post(ctx, "stale");
      expect(first.statusCode).toBe(201);
      expect(second.headers["idempotent-replayed"]).toBe("true");
      expect(
        ctx.db.prepare("select count(*) as n from companies").get(),
      ).toEqual({ n: 1 });
    });
  });
});

describe("undo", () => {
  const lastAudit = (ctx: Ctx, entity: string, action: string) =>
    (
      ctx.db
        .prepare(
          "select id from audit_log where entity = ? and action = ? order by id desc limit 1",
        )
        .get(entity, action) as { id: number }
    ).id;
  const undo = (ctx: Ctx, id: number, headers: Record<string, string>) =>
    ctx.app.inject({ method: "POST", url: `/api/undo/${id}`, headers });

  it("restores the previous values of an update, audited", async () => {
    const ctx = await setup();
    const { id } = await company(ctx, "Before");
    await ctx.app.inject({
      method: "PATCH",
      url: `/api/companies/${id}`,
      headers: ctx.root.headers,
      payload: { name: "After" },
    });
    const held = await undo(
      ctx,
      lastAudit(ctx, "companies", "update"),
      ctx.tokenHeaders,
    );
    expect(held.statusCode).toBe(202);
    const res = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("executed");
    expect(
      ctx.db.prepare("select name from companies where id = ?").get(id),
    ).toEqual({ name: "Before" });
    const row = ctx.db
      .prepare(
        "select cause, actor from audit_log where entity = 'companies' order by id desc limit 1",
      )
      .get() as { cause: string; actor: string };
    expect(row.cause).toMatch(/^undo:/);
    expect(row.actor).toMatch(/^token:/);
  });

  it("recreates a deleted record with the same id", async () => {
    const ctx = await setup();
    const { id } = await company(ctx, "Gone");
    await ctx.app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: ctx.root.headers,
    });
    const res = await undo(
      ctx,
      lastAudit(ctx, "companies", "delete"),
      ctx.root.headers,
    );
    expect(res.statusCode).toBe(200);
    expect(
      ctx.db.prepare("select name from companies where id = ?").get(id),
    ).toEqual({ name: "Gone" });
    // A second undo of the same entry finds the record back: refused.
    expect(
      (await undo(ctx, lastAudit(ctx, "companies", "delete"), ctx.root.headers))
        .statusCode,
    ).toBe(409);
  });

  it("removes a created record when a session undoes it", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const res = await undo(
      ctx,
      lastAudit(ctx, "companies", "create"),
      ctx.root.headers,
    );
    expect(res.statusCode).toBe(200);
    expect(exists(ctx, id)).toBe(false);
  });

  it("holds a Bearer undo of a create: 202 pending, nothing deleted until approved", async () => {
    const ctx = await setup();
    const { id } = await company(ctx);
    const held = await undo(
      ctx,
      lastAudit(ctx, "companies", "create"),
      ctx.tokenHeaders,
    );
    expect(held.statusCode).toBe(202);
    expect(held.json()).toMatchObject({ status: "pending" });
    expect(exists(ctx, id)).toBe(true);
    const approved = await ctx.app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: ctx.root.headers,
    });
    expect(approved.json().status).toBe("executed");
    expect(exists(ctx, id)).toBe(false);
  });

  it("refuses with 409 when the record changed since", async () => {
    const ctx = await setup();
    const { id } = await company(ctx, "v1");
    await ctx.app.inject({
      method: "PATCH",
      url: `/api/companies/${id}`,
      headers: ctx.root.headers,
      payload: { name: "v2" },
    });
    const entry = lastAudit(ctx, "companies", "update");
    await ctx.app.inject({
      method: "PATCH",
      url: `/api/companies/${id}`,
      headers: ctx.root.headers,
      payload: { name: "v3" },
    });
    const res = await undo(ctx, entry, ctx.root.headers);
    expect(res.statusCode).toBe(409);
    expect(
      ctx.db.prepare("select name from companies where id = ?").get(id),
    ).toEqual({ name: "v3" });
  });
});
