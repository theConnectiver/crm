import { afterEach, describe, expect, it } from "vitest";
import { exclusionReason, EXCLUDED } from "../src/mcp/descriptions.ts";
import { apiToolsOf } from "../src/mcp/server.ts";
import { operationKey, toOpenApiPath } from "../src/mcp/tools.ts";
import { makeMcpApp } from "./mcp-helpers.ts";

let current: Awaited<ReturnType<typeof makeMcpApp>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});
const setup = async () => (current = await makeMcpApp());

const real = (method: string) => method !== "HEAD" && method !== "OPTIONS";

describe("MCP parity matrix", () => {
  it("exposes every registered route as a tool or lists it as excluded with a reason", async () => {
    const { app } = await setup();
    const tools = apiToolsOf(app);
    const exposed = new Set(tools.map((t) => t.operation));
    const orphans = app.routeTable
      .filter((r) => real(r.method))
      .map((r) => operationKey(r.method, r.url))
      .filter((key) => {
        const [method, url] = [key.split(" ")[0]!, key.split(" ")[1]!];
        return !exposed.has(key) && !exclusionReason(method, url);
      });
    expect(orphans).toEqual([]);
  });

  it("keeps the exclusion list free of stale entries and of routes that are also tools", async () => {
    const { app } = await setup();
    const routes = new Set(
      app.routeTable
        .filter((r) => real(r.method))
        .map((r) => operationKey(r.method, r.url)),
    );
    const exposed = new Set(apiToolsOf(app).map((t) => t.operation));
    const stale = [...EXCLUDED.keys()].filter((k) => !routes.has(k));
    expect(stale).toEqual([]);
    expect([...EXCLUDED.keys()].filter((k) => exposed.has(k))).toEqual([]);
    for (const [key, reason] of EXCLUDED) {
      expect(reason.length, key).toBeGreaterThan(10);
    }
  });

  it("gives every tool a unique snake_case name, a real description and a valid input schema", async () => {
    const { app } = await setup();
    const tools = apiToolsOf(app);
    expect(tools.length).toBeGreaterThan(100);
    const names = tools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of tools) {
      expect(t.name, t.name).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
      expect(t.name.length, t.name).toBeLessThanOrEqual(64);
      expect(t.description.length, t.name).toBeGreaterThan(30);
      expect(t.inputSchema["type"], t.name).toBe("object");
      const props = t.inputSchema["properties"] as Record<string, unknown>;
      for (const r of (t.inputSchema["required"] ?? []) as string[]) {
        expect(props, `${t.name} requires ${r}`).toHaveProperty(r);
      }
      expect(JSON.stringify(t.inputSchema), t.name).not.toContain("$ref");
      for (const p of [...t.pathParams, ...t.queryParams]) {
        expect(props, `${t.name} ${p}`).toHaveProperty(p);
      }
    }
  });

  it("marks destructive operations with destructiveHint and reads with readOnlyHint", async () => {
    const { app } = await setup();
    for (const t of apiToolsOf(app)) {
      const a = t.annotations;
      if (t.method === "DELETE") expect(a.destructiveHint, t.name).toBe(true);
      if (t.path.startsWith("/api/admin/") && t.method !== "GET") {
        expect(a.destructiveHint, t.name).toBe(true);
      }
      if (t.method === "GET") {
        expect(a.readOnlyHint, t.name).toBe(true);
        expect(a.destructiveHint, t.name).toBe(false);
      }
      if (a.destructiveHint) {
        expect(a.readOnlyHint, t.name).toBe(false);
        expect(t.description, t.name).toMatch(
          /DESTRUCTIVE|Irreversible|Sends a real/i,
        );
      }
    }
    const byName = new Map(apiToolsOf(app).map((t) => [t.name, t]));
    for (const name of [
      "contacts_merge",
      "mail_send",
      "contacts_send_message",
      "mail_messages_act",
      "mail_invitation_answer",
      "calendar_events_reply",
      "contacts_delete",
    ]) {
      expect(byName.get(name)?.annotations.destructiveHint, name).toBe(true);
    }
  });

  it("documents the filter syntax in every record list tool", async () => {
    const { app } = await setup();
    const lists = apiToolsOf(app).filter((t) => t.acceptsFilters);
    expect(lists.map((t) => t.name)).toContain("contacts_list");
    for (const t of lists)
      expect(t.description, t.name).toContain("field@operator");
  });

  it("maps path spellings consistently", () => {
    expect(toOpenApiPath("/api/:entity/:id")).toBe("/api/{entity}/{id}");
  });
});
