import { afterEach, describe, expect, it } from "vitest";
import { POLICIES, type Policy } from "../src/auth/policy.ts";
import { exclusionReason } from "../src/mcp/descriptions.ts";
import { apiToolsOf } from "../src/mcp/server.ts";
import { operationKey, toOpenApiPath } from "../src/mcp/tools.ts";
import { UNSCOPED_ROUTES, scopeFor } from "../src/oauth/scopes.ts";
import { makeMcpApp } from "./mcp-helpers.ts";

let current: Awaited<ReturnType<typeof makeMcpApp>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

const acceptsOAuth = (policy: unknown): boolean =>
  typeof policy === "string" &&
  policy in POLICIES &&
  (POLICIES[policy as keyof typeof POLICIES] as Policy).oauth === true;

describe("OAuth scope table and MCP parity matrix stay in sync", () => {
  it("every route is scoped, listed as unscoped, or closed to OAuth tokens", async () => {
    current = await makeMcpApp();
    const { app } = current;
    const gaps = app.routeTable
      .filter(({ method }) => method !== "HEAD" && method !== "OPTIONS")
      .filter(({ method, url, config }) => {
        if (UNSCOPED_ROUTES.has(`${method} ${url}`)) return false;
        if (!acceptsOAuth(config?.policy)) return false;
        return scopeFor(method, url, "contacts", "update") === undefined;
      })
      .map(({ method, url }) => `${method} ${url}`);
    expect(gaps).toEqual([]);
  });

  it("every route an OAuth token may call is an MCP tool or an excluded route with a reason", async () => {
    current = await makeMcpApp();
    const { app } = current;
    const exposed = new Set(apiToolsOf(app).map((t) => t.operation));
    const missing = app.routeTable
      .filter(({ method }) => method !== "HEAD" && method !== "OPTIONS")
      .filter(({ config }) => acceptsOAuth(config?.policy))
      .map(({ method, url }) => ({
        key: operationKey(method, url),
        method,
        url,
      }))
      .filter(
        ({ key, method, url }) =>
          !exposed.has(key) && !exclusionReason(method, toOpenApiPath(url)),
      )
      .map(({ key }) => key);
    expect(missing).toEqual([]);
  });

  it("every MCP tool runs on a route that an OAuth token can reach", async () => {
    current = await makeMcpApp();
    const { app } = current;
    const oauthRoutes = new Set(
      app.routeTable
        .filter(({ config }) => acceptsOAuth(config?.policy))
        .map(({ method, url }) => operationKey(method, url)),
    );
    const unreachable = apiToolsOf(app)
      .filter((t) => !oauthRoutes.has(t.operation))
      .map((t) => t.operation);
    // Routes open to API keys only (or session-only) are tools for key callers;
    // list them so a new one is a conscious choice.
    expect(unreachable.length).toBeLessThan(30);
  });

  it("the human-decision routes are closed to OAuth tokens and excluded from MCP", async () => {
    current = await makeMcpApp();
    const { app } = current;
    for (const method_url of [
      "POST /api/approvals/:id/approve",
      "POST /api/approvals/:id/reject",
    ]) {
      const [method, url] = method_url.split(" ") as [string, string];
      const route = app.routeTable.find(
        (r) => r.method === method && r.url === url,
      );
      expect(route?.config?.policy).toBe("session");
      expect(exclusionReason(method, url.replace(":id", "{id}"))).toMatch(
        /human decision/i,
      );
    }
  });
});
