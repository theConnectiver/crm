import { afterEach, describe, expect, it } from "vitest";
import { makeMcpApp } from "./mcp-helpers.ts";

let current: Awaited<ReturnType<typeof makeMcpApp>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});
const setup = async (role: "write" | "read" = "write") =>
  (current = await makeMcpApp(role));

describe("/mcp endpoint", () => {
  it("answers 401 with a protected-resource pointer when no Bearer is sent", async () => {
    const { rpc } = await setup();
    const { res } = await rpc("initialize", {}, null);
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(
      /^Bearer resource_metadata="https?:\/\/[^"]+\/\.well-known\/oauth-protected-resource"$/,
    );
  });

  it("uses API_PUBLIC_URL for the pointer when it is set", async () => {
    const { makeBareApp } = await import("./helpers.ts");
    const { app, db } = await makeBareApp({
      API_PUBLIC_URL: "https://crm.example.test",
    });
    try {
      const res = await app.inject({
        method: "POST",
        url: "/mcp",
        payload: {},
      });
      expect(res.headers["www-authenticate"]).toBe(
        'Bearer resource_metadata="https://crm.example.test/.well-known/oauth-protected-resource"',
      );
    } finally {
      await app.close();
      db.close();
    }
  });

  it("initializes, then lists tools including the business tools", async () => {
    const { rpc } = await setup();
    const init = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(init.res.statusCode).toBe(200);
    expect((init.body as any).result.serverInfo.name).toBe("crm");
    expect((init.body as any).result.capabilities.tools).toBeDefined();
    const list = await rpc("tools/list");
    const names = (list.body as any).result.tools.map((t: any) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "contacts_list",
        "contacts_get",
        "contacts_create",
        "contacts_update",
        "contacts_delete",
        "mail_send",
        "search_everything",
        "contact_overview",
        "schedule_follow_up",
      ]),
    );
  });

  it("answers 401 with WWW-Authenticate to an anonymous GET or DELETE", async () => {
    const { app } = await setup();
    for (const method of ["GET", "DELETE"] as const) {
      const res = await app.inject({ method, url: "/mcp" });
      expect(res.statusCode).toBe(401);
      expect(res.headers["www-authenticate"]).toMatch(
        /^Bearer resource_metadata="https?:\/\/[^"]+\/\.well-known\/oauth-protected-resource"$/,
      );
    }
  });

  it("refuses an authenticated GET and DELETE: the endpoint is stateless", async () => {
    const { app, token } = await setup();
    for (const method of ["GET", "DELETE"] as const) {
      const res = await app.inject({
        method,
        url: "/mcp",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(405);
      expect(res.headers.allow).toBe("POST");
    }
  });
});

describe("tools/call on the real routes", () => {
  it("creates, reads, lists, updates and deletes a company with an API key", async () => {
    const { call } = await setup();
    const created = await call("companies_create", { body: { name: "Acme" } });
    expect(created.isError).toBeUndefined();
    const id = created.structuredContent.data.id;
    expect(created.structuredContent.status).toBe(201);

    const got = await call("companies_get", { id });
    expect(got.structuredContent.data.name).toBe("Acme");

    const listed = await call("companies_list", {
      filters: { "name@ilike": "%acm%" },
      limit: 5,
    });
    expect(listed.structuredContent.data.map((r: any) => r.id)).toEqual([id]);
    expect(listed.structuredContent.contentRange).toBe("0-0/1");

    const updated = await call("companies_update", {
      id,
      body: { city: "Lyon" },
    });
    expect(updated.structuredContent.data.city).toBe("Lyon");

    const deleted = await call("companies_delete", { id });
    // A Bearer delete is held for the user's approval, not run.
    expect(deleted.isError).toBeUndefined();
    expect(deleted.structuredContent.status).toBe(202);
    expect(deleted.structuredContent.pendingApproval).toBe(true);
    const still = await call("companies_get", { id });
    expect(still.structuredContent.data.name).toBe("Acme");
  });

  it("surfaces a 403 from the route as an isError result", async () => {
    const { call } = await setup("read");
    const res = await call("companies_create", { body: { name: "Nope" } });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    expect(res.content[0].text).toMatch(/^HTTP 403: .*read-only/);
  });

  it("answers 401 at the endpoint for a token that is not known", async () => {
    const { rpc } = await setup();
    const { res } = await rpc("tools/list", {}, "crm_not-a-real-token");
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toContain("invalid_token");
  });

  it("rejects unknown and missing arguments with a readable error", async () => {
    const { call } = await setup();
    const unknown = await call("companies_get", { id: 1, bogus: true });
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toMatch(/Unknown argument/);
    const missing = await call("companies_get", {});
    expect(missing.content[0].text).toMatch(/Missing required argument.*id/);
    const none = await call("no_such_tool", {});
    expect(none.content[0].text).toMatch(/Unknown tool/);
  });
});

describe("business tools, resources and prompt", () => {
  it("schedule_follow_up creates a task and contact_overview reports it", async () => {
    const { app, db, call } = await setup();
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name, last_name) values ('s1','Ada','Lovelace')",
    ).run();
    const contactId = (
      db.prepare("select id from contact_refs").get() as { id: number }
    ).id;
    const task = await call("schedule_follow_up", {
      contact_id: contactId,
      due_date: "2026-12-24T09:00:00Z",
      text: "Call about the quote",
    });
    expect(task.isError).toBeUndefined();
    const overview = await call("contact_overview", { id: contactId });
    expect(overview.isError).toBeUndefined();
    const data = overview.structuredContent.data;
    expect(data.contact.first_name).toBe("Ada");
    expect(data.open_tasks.map((t: any) => t.text)).toEqual([
      "Call about the quote",
    ]);
    void app;
    const bad = await call("schedule_follow_up", {
      contact_id: contactId,
      due_date: "soon",
      text: "x",
    });
    expect(bad.isError).toBe(true);
  });

  it("search_everything finds a record by name", async () => {
    const { call } = await setup();
    await call("companies_create", { body: { name: "Globex Corporation" } });
    const res = await call("search_everything", { query: "globex" });
    expect(
      res.structuredContent.data.records.map((r: any) => r.title),
    ).toContain("Globex Corporation");
  });

  it("reads crm:// resources and serves the daily_brief prompt", async () => {
    const { call, rpc } = await setup();
    const created = await call("companies_create", {
      body: { name: "Initech" },
    });
    const id = created.structuredContent.data.id;
    const read = await rpc("resources/read", { uri: `crm://companies/${id}` });
    expect(JSON.parse((read.body as any).result.contents[0].text).name).toBe(
      "Initech",
    );
    const missing = await rpc("resources/read", {
      uri: "crm://companies/99999",
    });
    expect((missing.body as any).error).toBeDefined();
    const templates = await rpc("resources/templates/list");
    expect((templates.body as any).result.resourceTemplates).toHaveLength(3);
    const prompt = await rpc("prompts/get", { name: "daily_brief" });
    expect((prompt.body as any).result.messages[0].content.text).toMatch(
      /tasks_list/,
    );
  });
});
