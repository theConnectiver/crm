import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { writeAudit } from "../src/audit.ts";
import { createRecord, updateRecord } from "../src/records/service.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

type Call = { url: string; headers: Headers; body: string };
const HOST = "hooks.exemple.fr";
const URL_OK = `https://${HOST}/in`;

let ctx: Awaited<ReturnType<typeof setup>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

async function setup(reply: () => Response = () => new Response("ok")) {
  const calls: Call[] = [];
  const transport: typeof fetch = async (input, init) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: Buffer.from(init?.body as ArrayBuffer).toString(),
    });
    return reply();
  };
  const c = await makeCalendarApp({
    env: { AUTOMATION_WEBHOOK_HOSTS: HOST },
    automationTransport: transport,
  });
  const ownerId = (email: string) =>
    (
      c.db.prepare("select id from users where email = ?").get(email) as {
        id: number;
      }
    ).id;
  return { ...c, calls, ownerId, tick: () => c.app.automationScheduler.tick() };
}

const post = (
  c: NonNullable<typeof ctx>,
  payload: Record<string, unknown>,
  who = c.a,
) =>
  c.app.inject({
    method: "POST",
    url: "/api/automations",
    headers: who.headers,
    payload,
  });

const webhook = (extra: Record<string, unknown> = {}) => ({
  name: "Affaire gagnée",
  trigger: "deal.stage_changed",
  conditions: [{ field: "stage", op: "eq", value: "won" }],
  action: "webhook",
  url: URL_OK,
  ...extra,
});

const moveDeal = (c: NonNullable<typeof ctx>, stage: string) => {
  const deal = createRecord(
    c.db,
    "deals",
    { name: "Contrat Martin", stage: "opportunity" },
    "t",
    c.ownerId(c.a.email),
  );
  updateRecord(c.db, "deals", Number(deal["id"]), { stage }, "t");
};

describe("automations: webhook", () => {
  it("fires one signed call when a deal reaches the stage, secret shown once", async () => {
    ctx = await setup();
    const created = await post(ctx, webhook());
    expect(created.statusCode).toBe(201);
    const { secret, id } = created.json();
    expect(secret).toMatch(/^whsec_/);
    const list = await ctx.app.inject({
      method: "GET",
      url: "/api/automations",
      headers: ctx.a.headers,
    });
    expect(JSON.stringify(list.json())).not.toContain(secret);
    expect(ctx.logs.join("\n")).not.toContain(secret);
    expect(
      (
        ctx.db
          .prepare("select secret_sealed s from automations where id = ?")
          .get(id) as { s: string }
      ).s,
    ).not.toContain(secret);

    moveDeal(ctx, "won");
    await ctx.tick();
    await ctx.tick();

    expect(ctx.calls).toHaveLength(1);
    const call = ctx.calls[0]!;
    expect(new URL(call.url).host).toBe(HOST);
    const ts = call.headers.get("x-cosmo-timestamp")!;
    const expected = `v1=${createHmac("sha256", secret).update(`${ts}.${call.body}`).digest("hex")}`;
    expect(call.headers.get("x-cosmo-signature")).toBe(expected);
    expect(JSON.parse(call.body).event).toBe("deal.stage_changed");

    const log = await ctx.app.inject({
      method: "GET",
      url: `/api/automations/${id}/deliveries`,
      headers: ctx.a.headers,
    });
    expect(log.json()).toMatchObject([
      { status: "sent", attempts: 1, httpStatus: 200 },
    ]);
  });

  it("does not fire when the condition does not match", async () => {
    ctx = await setup();
    await post(ctx, webhook());
    moveDeal(ctx, "lost");
    await ctx.tick();
    expect(ctx.calls).toHaveLength(0);
  });

  it("refuses a foreign host, an IP literal, http and a port at creation", async () => {
    ctx = await setup();
    for (const url of [
      "https://evil.example.org/x",
      "https://203.0.113.9/x",
      "http://hooks.exemple.fr/x",
      "https://hooks.exemple.fr:8443/x",
    ]) {
      expect((await post(ctx, webhook({ url }))).statusCode).toBe(400);
    }
  });

  it("refuses a stored foreign host before connecting", async () => {
    ctx = await setup();
    const { id } = (await post(ctx, webhook())).json();
    ctx.db
      .prepare("update automations set webhook_url = ? where id = ?")
      .run("https://evil.example.org/x", id);
    moveDeal(ctx, "won");
    await ctx.tick();
    expect(ctx.calls).toHaveLength(0);
    const row = ctx.db
      .prepare("select status, error from automation_deliveries")
      .get() as { status: string; error: string };
    expect(row.status).toBe("failed");
    expect(row.error).toContain("allowlist");
  });

  it("does not follow a redirect", async () => {
    ctx = await setup(
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example.org/" },
        }),
    );
    await post(ctx, webhook());
    moveDeal(ctx, "won");
    await ctx.tick();
    expect(ctx.calls).toHaveLength(1);
    expect(
      ctx.db.prepare("select status from automation_deliveries").get(),
    ).toMatchObject({ status: "failed" });
  });

  it("retries a failing endpoint a bounded number of times", async () => {
    ctx = await setup(() => new Response("no", { status: 500 }));
    await post(ctx, webhook());
    moveDeal(ctx, "won");
    for (let i = 0; i < 6; i++) {
      await ctx.tick();
      ctx.db
        .prepare("update automation_deliveries set next_attempt_at = 0")
        .run();
    }
    expect(ctx.calls).toHaveLength(4);
    expect(
      ctx.db
        .prepare("select status, attempts from automation_deliveries")
        .get(),
    ).toMatchObject({ status: "failed", attempts: 4 });
  });

  it("refuses an allowed name that resolves to a private address", async () => {
    const c = await makeCalendarApp({
      env: { AUTOMATION_WEBHOOK_HOSTS: HOST },
      automationResolver: async () => [{ address: "10.0.0.5", family: 4 }],
    });
    ctx = {
      ...c,
      calls: [],
      ownerId: () => 0,
      tick: () => c.app.automationScheduler.tick(),
    } as never;
    await post(ctx!, webhook());
    const owner = (
      c.db.prepare("select id from users where email = ?").get(c.a.email) as {
        id: number;
      }
    ).id;
    const deal = createRecord(
      c.db,
      "deals",
      { name: "X", stage: "a" },
      "t",
      owner,
    );
    updateRecord(c.db, "deals", Number(deal["id"]), { stage: "won" }, "t");
    await c.app.automationScheduler.tick();
    const row = c.db
      .prepare("select status, error from automation_deliveries")
      .get() as { status: string; error: string };
    expect(row.status).toBe("pending");
    expect(row.error).toContain("non-public");
  });
});

describe("automations: task action and scoping", () => {
  it("creates a task for a new contact, without looping", async () => {
    ctx = await setup();
    const res = await post(ctx, {
      name: "Relance",
      trigger: "contact.created",
      action: "create_task",
      taskText: "Appeler Camille Martin",
      taskDueDays: 2,
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().secret).toBeNull();
    const owner = ctx.ownerId(ctx.a.email);
    const contact = ctx.db
      .prepare(
        "insert into contact_refs (stalwart_id, first_name, last_name, owner_id) values ('s1','Camille','Martin',?) returning id",
      )
      .get(owner) as { id: number };
    writeAudit(ctx.db, {
      actor: "t",
      action: "create",
      entity: "contacts",
      recordId: contact.id,
      after: { id: contact.id, owner_id: owner },
    });
    await ctx.tick();
    await ctx.tick();
    const tasks = ctx.db
      .prepare("select text, contact_id, owner_id from tasks")
      .all();
    expect(tasks).toEqual([
      {
        text: "Appeler Camille Martin",
        contact_id: contact.id,
        owner_id: owner,
      },
    ]);
  });

  it("keeps rules owner-scoped; the super-admin can disable any", async () => {
    ctx = await setup();
    const { id } = (await post(ctx, webhook())).json();
    const other = await ctx.app.inject({
      method: "GET",
      url: `/api/automations/${id}/deliveries`,
      headers: ctx.b.headers,
    });
    expect(other.statusCode).toBe(404);
    expect(
      (
        await ctx.app.inject({
          method: "GET",
          url: "/api/automations",
          headers: ctx.b.headers,
        })
      ).json(),
    ).toEqual([]);
    const off = await ctx.app.inject({
      method: "PATCH",
      url: `/api/automations/${id}`,
      headers: ctx.root.headers,
      payload: { enabled: false },
    });
    expect(off.json().enabled).toBe(false);
    moveDeal(ctx, "won");
    await ctx.tick();
    expect(ctx.calls).toHaveLength(0);
  });
});
