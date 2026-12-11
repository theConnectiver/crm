import { afterEach, describe, expect, it } from "vitest";
import {
  auditJournal,
  callbackFromHop,
  injectHttp,
  runAssistantTask,
  runLoop,
  type ConsentProvider,
} from "../src/assistant/index.ts";
import { mcpClient } from "../src/assistant/mcp-client.ts";
import {
  openAiChat,
  type ChatModel,
  type ToolCallRequest,
} from "../src/assistant/model.ts";
import { connectOAuth } from "../src/assistant/oauth-client.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeCalendarApp>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const ORIGIN = "http://localhost:80";
const FORM = { "content-type": "application/x-www-form-urlencoded" };
const SCOPES = ["contacts:read", "contacts:write", "calendar:write"];

/** The owner ticks every box on the real consent page, signed in with their session. */
const ownerConsent =
  (c: Ctx, headers: Record<string, string>): ConsentProvider =>
  async (authorizeUrl) => {
    const query = authorizeUrl.split("?")[1]!;
    const res = await c.app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { ...headers, ...FORM },
      payload:
        query +
        "&decision=allow&" +
        new URLSearchParams(SCOPES.map((s) => ["grant", s])).toString(),
    });
    expect(res.statusCode).toBe(200);
    return callbackFromHop(res.body);
  };

const call = (name: string, args: unknown, id = "c1"): ToolCallRequest => ({
  id,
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
const enable = (c: Ctx, scopes = SCOPES) =>
  c.db
    .prepare(
      "update assistant_config set enabled = 1, endpoint_url = 'http://model.test/v1', allowed_scopes = ? where id = 1",
    )
    .run(JSON.stringify(scopes));

describe("assistant loop as an OAuth client", () => {
  it("gets its token through consent, lists the same tools as any client, and a held action stays held", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    enable(c);
    const http = injectHttp(c.app);
    // Another client, same scopes, same owner.
    const other = await connectOAuth({
      http,
      origin: ORIGIN,
      scopes: SCOPES,
      consent: ownerConsent(c, c.a.headers),
      clientName: "Other client",
    });
    const otherTools = await mcpClient(
      http,
      () => other.tokens.accessToken,
    ).listTools();

    let offered: { name: string }[] = [];
    const script = scripted([
      {
        toolCalls: [
          call("calendar_events_reply", {
            accountId: c.a.accountId,
            eventId: "ev1",
            body: { status: "accepted" },
          }),
        ],
      },
      { content: "En attente de votre accord." },
    ]);
    const trace = await runAssistantTask({
      db: c.db,
      secret: "unused-with-stub",
      http,
      origin: ORIGIN,
      consent: ownerConsent(c, c.a.headers),
      task: "Réponds à l'invitation",
      model: {
        chat: (input) => ((offered = [...input.tools]), script.chat(input)),
      },
    });

    expect(trace.status).toBe("done");
    expect(trace.held).toHaveLength(1);
    const id = trace.held[0]!;
    const row = c.db
      .prepare("select status, user_id from pending_actions where id = ?")
      .get(id) as { status: string; user_id: number };
    expect(row.status).toBe("pending");
    const owner = c.db
      .prepare("select id from users where email = ?")
      .get("a@example.test") as { id: number };
    expect(row.user_id).toBe(owner.id);

    // Tool list equality: what the model was offered is what the other client sees.
    expect(offered.map((t) => t.name)).toEqual(otherTools.map((t) => t.name));
    expect(offered.length).toBeGreaterThan(10);

    // Journal: one audit row, actor assistant, with the step trace.
    const audit = c.db
      .prepare(
        "select actor, after_json from audit_log where entity = 'assistant_run'",
      )
      .all() as { actor: string; after_json: string }[];
    expect(audit.length).toBeGreaterThanOrEqual(1);
    expect(audit[0]!.actor).toMatch(/^assistant:[0-9a-f-]{36}$/);
    expect(JSON.parse(audit[0]!.after_json).held).toEqual([id]);
  });

  it("classifies the loop's own audit rows as assistant and other OAuth clients as client", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    enable(c);
    const http = injectHttp(c.app);
    // Another OAuth client acts for the same owner and writes a record.
    const other = await connectOAuth({
      http,
      origin: ORIGIN,
      scopes: SCOPES,
      consent: ownerConsent(c, c.a.headers),
      clientName: "Assistant",
    });
    // A real third-party client registers its own redirect URI, never the assistant's.
    c.db
      .prepare("update oauth_clients set redirect_uris = ? where client_id = ?")
      .run(JSON.stringify(["https://app.example.test/cb"]), other.clientId);
    await mcpClient(http, () => other.tokens.accessToken).listTools();
    await runAssistantTask({
      db: c.db,
      secret: "s",
      http,
      origin: ORIGIN,
      consent: ownerConsent(c, c.a.headers),
      task: "crée un contact",
      model: scripted([
        {
          toolCalls: [call("contacts_create", { body: { first_name: "Via" } })],
        },
        { content: "fait" },
      ]),
    });

    const feed = async (actor: string) =>
      (
        await c.app.inject({
          method: "GET",
          url: `/api/audit?actor=${actor}`,
          headers: c.root.headers,
        })
      ).json().items as { actor: string; entity: string; actorKind: string }[];
    const assistant = await feed("assistant");
    const clients = await feed("client");
    // Rows written by the loop's code path: its run trace and its OAuth client's own writes.
    expect(assistant.some((i) => i.entity === "assistant_run")).toBe(true);
    expect(assistant.some((i) => i.actor.startsWith("oauth:"))).toBe(true);
    expect(assistant.every((i) => i.actorKind === "assistant")).toBe(true);
    // The other OAuth client stays "client", and never shows under Assistant.
    expect(clients.length).toBeGreaterThan(0);
    expect(clients.every((i) => i.actorKind === "client")).toBe(true);
    const ids = (rows: { actor: string }[]) =>
      new Set(rows.flatMap((i) => /^oauth:([^:]+)/.exec(i.actor)?.[1] ?? []));
    const [assistantId] = ids(assistant);
    expect(ids(clients).has(assistantId!)).toBe(false);
    expect(ids(assistant).size).toBe(1);
  });

  it("refuses mail and out-of-list scopes before any request", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    for (const bad of [["mail:read"], ["contacts:read", "delete"], []]) {
      await expect(
        connectOAuth({
          http: injectHttp(c.app),
          origin: ORIGIN,
          scopes: bad,
          consent: async () => {
            throw new Error("must not be reached");
          },
        }),
      ).rejects.toThrow(/scopes refused/);
    }
    // A config row carrying a mail scope never reaches the consent page.
    enable(c, ["contacts:read", "mail:read"]);
    const trace = runAssistantTask({
      db: c.db,
      secret: "s",
      http: injectHttp(c.app),
      origin: ORIGIN,
      consent: async () => {
        throw new Error("consent must not be asked for mail");
      },
      task: "t",
      model: scripted([{ content: "x" }]),
    });
    // mail:read is filtered out of the config list; the remaining scope is asked.
    await expect(trace).rejects.toThrow(/consent must not be asked/);
  });

  it("does not run when the owner declines or the assistant is disabled", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    const base = {
      db: c.db,
      secret: "s",
      http: injectHttp(c.app),
      origin: ORIGIN,
      task: "t",
      model: scripted([{ content: "x" }]),
    };
    await expect(
      runAssistantTask({ ...base, consent: ownerConsent(c, c.a.headers) }),
    ).rejects.toThrow(/disabled/);
    enable(c);
    await expect(
      runAssistantTask({
        ...base,
        consent: async (u) =>
          `http://127.0.0.1/assistant/callback?error=access_denied&state=${new URL(u, ORIGIN).searchParams.get("state")}`,
      }),
    ).rejects.toThrow(/consent refused: access_denied/);
  });
});

describe("loop bounds", () => {
  const mcp = {
    listTools: async () => [{ name: "t", inputSchema: { type: "object" } }],
    callTool: async () => ({ isError: false, text: "ok" }),
  };

  it("stops at max steps and journals the trace", async () => {
    const seen: string[] = [];
    const trace = await runLoop({
      model: scripted([{ toolCalls: [call("t", {})] }]),
      mcp,
      task: "boucle",
      maxSteps: 3,
      journal: (t) => seen.push(t.status),
    });
    expect(trace.status).toBe("max_steps");
    expect(trace.modelCalls).toBe(3);
    expect(trace.steps).toHaveLength(3);
    expect(seen).toEqual(["max_steps"]);
  });

  it("stops when the time budget is spent", async () => {
    let t = 0;
    const trace = await runLoop({
      model: scripted([{ toolCalls: [call("t", {})] }]),
      mcp,
      task: "lent",
      maxMs: 1000,
      now: () => (t += 600),
      journal: () => undefined,
    });
    expect(trace.status).toBe("timeout");
  });

  it("refuses an unknown tool and malformed arguments without calling the server", async () => {
    let calls = 0;
    const trace = await runLoop({
      model: scripted([
        {
          toolCalls: [
            call("nope", {}),
            { id: "c2", name: "t", arguments: "[1]" },
          ],
        },
        { content: "fin" },
      ]),
      mcp: {
        ...mcp,
        callTool: async () => (calls++, { isError: false, text: "" }),
      },
      task: "x",
      journal: () => undefined,
    });
    expect(calls).toBe(0);
    expect(trace.steps.map((s) => s.kind)).toEqual(["refused", "refused"]);
    expect(trace.answer).toBe("fin");
  });

  it("aborts an in-flight tool call when the time budget runs out", async () => {
    let aborted = false;
    const trace = await runLoop({
      model: scripted([{ toolCalls: [call("t", {})] }, { content: "x" }]),
      mcp: {
        ...mcp,
        callTool: (_n, _a, o) =>
          new Promise((_, reject) =>
            o?.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            }),
          ),
      },
      task: "bloqué",
      maxMs: 50,
      journal: () => undefined,
    });
    expect(aborted).toBe(true);
    expect(trace.status).toBe("error");
  });

  it("redacts secrets in the stored result excerpt", async () => {
    const trace = await runLoop({
      model: scripted([{ toolCalls: [call("t", {})] }, { content: "fin" }]),
      mcp: {
        ...mcp,
        callTool: async () => ({
          isError: false,
          text: JSON.stringify({ name: "x", api_key: "sk-secret-value" }),
        }),
      },
      task: "x",
      journal: () => undefined,
    });
    const step = trace.steps[0] as { excerpt: string };
    expect(step.excerpt).not.toContain("sk-secret-value");
    expect(step.excerpt).toContain("[redacted]");
  });

  it("journals an error when the model fails", async () => {
    ctx = await makeCalendarApp();
    const c = ctx;
    const trace = await runLoop({
      model: {
        chat: async () => {
          throw new Error("model endpoint answered 500");
        },
      },
      mcp,
      task: "x",
      journal: auditJournal(c.db),
    });
    expect(trace.status).toBe("error");
    const row = c.db
      .prepare(
        "select after_json from audit_log where entity = 'assistant_run'",
      )
      .get() as { after_json: string };
    expect(JSON.parse(row.after_json).error).toMatch(/500/);
  });
});

describe("model call", () => {
  it("does not follow redirects", async () => {
    let init: RequestInit | undefined;
    const model = openAiChat({
      url: "http://model.test/v1/chat",
      model: "m",
      fetch: async (_u, i) => (
        (init = i),
        new Response(
          JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
        )
      ),
    });
    await model.chat({ messages: [], tools: [] });
    expect(init?.redirect).toBe("manual");
  });

  it("reports a refused connection as an unreachable model", async () => {
    const model = openAiChat({
      url: "http://127.0.0.1:9/v1",
      model: "m",
      fetch: async () => {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error("connect ECONNREFUSED"), {
            code: "ECONNREFUSED",
          }),
        });
      },
    });
    await expect(model.chat({ messages: [], tools: [] })).rejects.toThrow(
      "The model could not be reached.",
    );
  });
});
