import { afterEach, describe, expect, it } from "vitest";
import type { ChatModel, ToolCallRequest } from "../src/assistant/model.ts";
import { failInterruptedTasks } from "../src/assistant/tasks.ts";
import { makeCalendarApp, SAME_SITE } from "./calendar-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeCalendarApp>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const SCOPES = ["contacts:read", "contacts:write", "calendar:write"];
const call = (name: string, args: unknown): ToolCallRequest => ({
  id: "c1",
  name,
  arguments: JSON.stringify(args),
});
const scripted = (
  steps: { content?: string; toolCalls?: ToolCallRequest[] }[],
): ChatModel => {
  let i = 0;
  return {
    async chat() {
      const s = steps[Math.min(i++, steps.length - 1)]!;
      return { content: s.content ?? null, toolCalls: s.toolCalls ?? [] };
    },
  };
};
const enable = (c: Ctx) =>
  c.db
    .prepare(
      "update assistant_config set enabled = 1, endpoint_url = 'http://model.test/v1', allowed_scopes = ? where id = 1",
    )
    .run(JSON.stringify(SCOPES));
const queue = (c: Ctx, task = "Fais le point") =>
  c.app.inject({
    method: "POST",
    url: "/api/assistant/tasks",
    headers: c.a.headers,
    payload: { task },
  });
const get = (c: Ctx, id: number, headers = c.a.headers) =>
  c.app.inject({ method: "GET", url: `/api/assistant/tasks/${id}`, headers });
/** The app waits for running tasks when it closes; poll the row instead of sleeping. */
const settled = async (c: Ctx, id: number, headers = c.a.headers) => {
  for (let i = 0; i < 200; i++) {
    const r = (await get(c, id, headers)).json();
    if (r.status === "done" || r.status === "failed") return r;
    await new Promise((res) => setImmediate(res));
  }
  throw new Error("task did not finish");
};

describe("assistant tasks", () => {
  it("runs a queued task to done and links the held action back to it", async () => {
    ctx = await makeCalendarApp({
      assistantModel: scripted([
        {
          toolCalls: [
            call("calendar_events_reply", {
              accountId: "acc-a",
              eventId: "ev1",
              body: { status: "accepted" },
            }),
          ],
        },
        { content: "En attente de votre accord." },
      ]),
    });
    const c = ctx;
    enable(c);
    const res = await queue(c);
    expect(res.statusCode).toBe(201);
    const task = await settled(c, res.json().id);
    expect(task.status).toBe("done");
    expect(task.answer).toBe("En attente de votre accord.");
    expect(task.trace.steps.length).toBeGreaterThan(0);
    expect(task.heldActions).toHaveLength(1);
    const held = c.db
      .prepare(
        "select status, assistant_task_id from pending_actions where id = ?",
      )
      .get(task.heldActions[0]) as {
      status: string;
      assistant_task_id: number;
    };
    expect(held).toEqual({ status: "pending", assistant_task_id: task.id });
  });

  it("ends failed with its trace when the loop is cut by its limits", async () => {
    ctx = await makeCalendarApp({
      assistantModel: scripted([{ toolCalls: [call("no_such_tool", {})] }]),
    });
    const c = ctx;
    enable(c);
    const task = await settled(c, (await queue(c)).json().id);
    expect(task.status).toBe("failed");
    expect(task.error).toMatch(/max_steps/);
    expect(task.trace.status).toBe("max_steps");
  });

  it("refuses to queue while the assistant is disabled", async () => {
    ctx = await makeCalendarApp();
    const res = await queue(ctx);
    expect(res.statusCode).toBe(409);
    expect(
      ctx.db.prepare("select count(*) as n from assistant_tasks").get(),
    ).toEqual({ n: 0 });
  });

  it("shows a task to its owner only", async () => {
    ctx = await makeCalendarApp({
      assistantModel: scripted([{ content: "ok" }]),
    });
    const c = ctx;
    enable(c);
    const id = (await queue(c)).json().id;
    await settled(c, id);
    expect((await get(c, id, c.b.headers)).statusCode).toBe(404);
    const list = await c.app.inject({
      method: "GET",
      url: "/api/assistant/tasks",
      headers: c.b.headers,
    });
    expect(list.json()).toEqual({ enabled: true, tasks: [] });
  });

  it("tells any session whether the assistant is switched on", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    const list = () =>
      c.app.inject({
        method: "GET",
        url: "/api/assistant/tasks",
        headers: c.b.headers,
      });
    expect((await list()).json().enabled).toBe(false);
    enable(c);
    expect((await list()).json().enabled).toBe(true);
  });

  it("rejects requests without a session", async () => {
    ctx = await makeCalendarApp();
    const res = await ctx.app.inject({
      method: "POST",
      url: "/api/assistant/tasks",
      headers: SAME_SITE,
      payload: { task: "x" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("marks tasks left open by a stopped server as failed explicitly", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    const user = c.db
      .prepare("select id from users where email = 'a@example.test'")
      .get() as { id: number };
    c.db
      .prepare(
        "insert into assistant_tasks (user_id, task, status, created_at) values (?, 't', 'running', 0), (?, 'u', 'queued', 0)",
      )
      .run(user.id, user.id);
    expect(failInterruptedTasks(c.db, () => 5)).toBe(2);
    const rows = c.db
      .prepare("select status, error from assistant_tasks")
      .all() as { status: string; error: string }[];
    expect(
      rows.every((r) => r.status === "failed" && /restart/.test(r.error)),
    ).toBe(true);
  });

  it("runs one task at a time per user", async () => {
    let running = 0;
    let peak = 0;
    const model: ChatModel = {
      async chat() {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((res) => setTimeout(res, 20));
        running -= 1;
        return { content: "ok", toolCalls: [] };
      },
    };
    ctx = await makeCalendarApp({ assistantModel: model });
    const c = ctx;
    enable(c);
    const ids = [(await queue(c)).json().id, (await queue(c)).json().id];
    for (const id of ids) expect((await settled(c, id)).status).toBe("done");
    expect(peak).toBe(1);
  });

  it("stores the unreachable-model message when the configured endpoint refuses connections", async () => {
    ctx = await makeCalendarApp({ env: { API_PUBLIC_URL: "https://crm.cosmohpi.com", TRUST_PROXY: "1" } });
    const c = ctx;
    const put = await c.app.inject({
      method: "PUT",
      url: "/api/admin/assistant-config",
      headers: c.root.headers,
      payload: {
        endpointUrl: "http://127.0.0.1:9/v1",
        apiKey: "dummy-key",
        allowedScopes: ["contacts:read"],
        enabled: true,
      },
    });
    expect(put.statusCode).toBe(200);
    const res = await c.app.inject({
      method: "POST",
      url: "/api/assistant/tasks",
      headers: c.root.headers,
      payload: { task: "Qui dois-je relancer ?" },
    });
    expect(res.statusCode).toBe(201);
    const task = await settled(c, res.json().id, c.root.headers);
    (await import("node:fs")).writeFileSync("/tmp/claude-0/s/058066188042/scratchpad/repro.json", JSON.stringify(task));
    expect(task.status).toBe("failed");
    expect(task.error).toBe("The model could not be reached.");
  });
});
