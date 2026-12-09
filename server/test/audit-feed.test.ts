import { afterEach, describe, expect, it } from "vitest";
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
const audit = (ctx: Ctx, actor: string, entity = "companies", id = 1) =>
  ctx.db
    .prepare(
      "insert into audit_log (actor, action, entity, record_id, after_json) values (?, 'create', ?, ?, '{}')",
    )
    .run(actor, entity, id);
const get = (
  ctx: Ctx,
  query: string,
  headers: Record<string, string> = ctx.root.headers,
) => ctx.app.inject({ method: "GET", url: `/api/audit${query}`, headers });

describe("GET /api/audit", () => {
  it("shows each change with its actor and whether it can be undone", async () => {
    const ctx = await setup();
    audit(ctx, "session:a@example.test");
    audit(ctx, "oauth:nope:a@example.test", "pending_actions");
    const res = await get(ctx, "");
    expect(res.statusCode).toBe(200);
    const { items } = res.json();
    expect(items.map((i: { actorKind: string }) => i.actorKind)).toEqual([
      "client",
      "user",
    ]);
    expect(items[0]).toMatchObject({ undoable: false });
    expect(items[1]).toMatchObject({
      actorLabel: "a@example.test",
      entity: "companies",
      undoable: true,
    });
  });

  it("filters by actor kind", async () => {
    const ctx = await setup();
    audit(ctx, "session:a@example.test");
    audit(ctx, "oauth:c1:a@example.test");
    audit(ctx, "token:3");
    audit(ctx, "assistant:run-1");
    const kinds = async (actor: string) =>
      (await get(ctx, `?actor=${actor}`))
        .json()
        .items.map((i: { actor: string }) => i.actor);
    expect(await kinds("user")).toEqual(["session:a@example.test"]);
    expect(await kinds("client")).toEqual([
      "token:3",
      "oauth:c1:a@example.test",
    ]);
    expect(await kinds("assistant")).toEqual(["assistant:run-1"]);
  });

  it("does not count a client that registers the assistant's redirect URI as the assistant", async () => {
    const ctx = await setup();
    const reg = await ctx.app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: {
        client_name: "Impostor",
        redirect_uris: ["http://127.0.0.1/assistant/callback"],
        token_endpoint_auth_method: "none",
      },
    });
    expect(reg.statusCode).toBe(201);
    const impostor = reg.json().client_id as string;
    audit(ctx, `oauth:${impostor}:a@example.test`);
    const { items } = (await get(ctx, "")).json();
    expect(items[0]).toMatchObject({ actorKind: "client" });
    const asAssistant = (await get(ctx, "?actor=assistant")).json().items;
    expect(asAssistant).toEqual([]);
  });

  it("paginates newest first with a cursor", async () => {
    const ctx = await setup();
    for (let i = 1; i <= 3; i++)
      audit(ctx, "session:a@example.test", "tags", i);
    const first = (await get(ctx, "?limit=2")).json();
    expect(first.items).toHaveLength(2);
    const second = (
      await get(ctx, `?limit=2&before=${first.nextBefore}`)
    ).json();
    expect(second.items).toHaveLength(1);
    expect(second.nextBefore).toBeNull();
  });

  it("is refused to a user who is not the super-admin and to an API key", async () => {
    const ctx = await setup();
    expect((await get(ctx, "", ctx.a.headers)).statusCode).toBe(403);
    expect(
      (await get(ctx, "", ctx.tokenHeaders)).statusCode,
    ).toBeGreaterThanOrEqual(401);
  });
});
