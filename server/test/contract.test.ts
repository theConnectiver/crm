import { Validator } from "@seriousme/openapi-schema-validator";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { findSchemaViolations } from "../src/openapi.ts";
import { makeApp } from "./helpers.ts";

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length) await apps.pop()!.close();
});
async function fresh() {
  const { app, db } = await makeApp();
  apps.push(app, { close: async () => void db.close() } as FastifyInstance);
  return app;
}

describe("OpenAPI document", () => {
  it("is served at /openapi.json as OpenAPI 3.1", async () => {
    const app = await fresh();
    const res = await app.inject({ method: "GET", url: "/openapi.json" });
    expect(res.statusCode).toBe(200);
    expect(res.json().openapi).toBe("3.1.0");
  });

  it("passes the OpenAPI 3.1 validator", async () => {
    const app = await fresh();
    const doc = (
      await app.inject({ method: "GET", url: "/openapi.json" })
    ).json();
    const validator = new Validator();
    const result = await validator.validate(doc);
    expect(result.errors).toBeUndefined();
    expect(validator.version).toBe("3.1");
    expect(result.valid).toBe(true);
  });

  it("describes every records operation and /healthz", async () => {
    const app = await fresh();
    const doc = (
      await app.inject({ method: "GET", url: "/openapi.json" })
    ).json();
    expect(Object.keys(doc.paths).sort()).toEqual([
      "/api/activity",
      "/api/admin/accounts",
      "/api/admin/accounts/adopt",
      "/api/admin/accounts/{id}",
      "/api/admin/accounts/{id}/aliases",
      "/api/admin/accounts/{id}/aliases/{key}",
      "/api/admin/accounts/{id}/password",
      "/api/admin/ai-access",
      "/api/admin/ai-access/keys",
      "/api/admin/ai-access/keys/{id}",
      "/api/admin/ai-access/log",
      "/api/admin/assistant-config",
      "/api/admin/assistant-config/start",
      "/api/admin/assistant-config/test",
      "/api/admin/assistant/weekly-review",
      "/api/admin/certificates",
      "/api/admin/domains",
      "/api/admin/domains/{id}",
      "/api/admin/domains/{id}/dkim",
      "/api/admin/domains/{id}/dkim/{keyId}",
      "/api/admin/domains/{id}/dns",
      "/api/admin/domains/{id}/dns/check",
      "/api/admin/groups",
      "/api/admin/groups/{id}",
      "/api/admin/groups/{id}/members",
      "/api/admin/groups/{id}/members/{accountId}",
      "/api/admin/lists",
      "/api/admin/lists/{id}",
      "/api/admin/lists/{id}/recipients",
      "/api/admin/lists/{id}/recipients/{address}",
      "/api/admin/logs",
      "/api/admin/members",
      "/api/admin/members/{id}",
      "/api/admin/queue",
      "/api/admin/queue/{id}",
      "/api/admin/queue/{id}/retry",
      "/api/admin/reports/{family}/{direction}",
      "/api/admin/reports/{family}/{direction}/{id}",
      "/api/admin/restore-drills",
      "/api/admin/roles",
      "/api/admin/roles/{id}",
      "/api/admin/spam/accounts/{accountId}/senders/{list}",
      "/api/admin/spam/accounts/{accountId}/senders/{list}/{id}",
      "/api/admin/spam/ips/{list}",
      "/api/admin/spam/ips/{list}/{id}",
      "/api/admin/spam/learning",
      "/api/admin/spam/settings",
      "/api/admin/teams",
      "/api/admin/teams/{id}",
      "/api/admin/todo",
      "/api/admin/vitals",
      "/api/agent-events",
      "/api/approvals",
      "/api/approvals/{id}",
      "/api/approvals/{id}/approve",
      "/api/approvals/{id}/reject",
      "/api/assistant/tasks",
      "/api/assistant/tasks/{id}",
      "/api/attachments",
      "/api/attachments/{id}",
      "/api/audit",
      "/api/auth/login",
      "/api/automations",
      "/api/automations/{id}",
      "/api/automations/{id}/deliveries",
      "/api/booking/{token}",
      "/api/booking/{token}/book",

      "/api/calendar/accounts",
      "/api/calendar/accounts/{accountId}/appointments",
      "/api/calendar/accounts/{accountId}/appointments/{uid}",
      "/api/calendar/accounts/{accountId}/appointments/{uid}/cancel",
      "/api/calendar/accounts/{accountId}/booking-link",
      "/api/calendar/accounts/{accountId}/calendars",
      "/api/calendar/accounts/{accountId}/events",
      "/api/calendar/accounts/{accountId}/events/{eventId}",
      "/api/calendar/accounts/{accountId}/events/{eventId}/reply",
      "/api/calendar/accounts/{accountId}/free-busy",
      "/api/calendar/accounts/{accountId}/ics-feed",
      "/api/companies/{id}/hub",
      "/api/contacts/merge",
      "/api/contacts/{id}/compose-context",
      "/api/contacts/{id}/messages",
      "/api/contacts/{id}/timeline",
      "/api/events",
      "/api/feeds/ics/{token}/calendar.ics",
      "/api/intake/prefs",
      "/api/intake/{id}/undo",
      "/api/mail/accounts",
      "/api/mail/accounts/{accountId}/blobs",
      "/api/mail/accounts/{accountId}/blobs/{blobId}",
      "/api/mail/accounts/{accountId}/drafts",
      "/api/mail/accounts/{accountId}/drafts/{emailId}",
      "/api/mail/accounts/{accountId}/identities",
      "/api/mail/accounts/{accountId}/links",
      "/api/mail/accounts/{accountId}/links/{id}",
      "/api/mail/accounts/{accountId}/mailboxes",
      "/api/mail/accounts/{accountId}/mailboxes/{mailboxId}",
      "/api/mail/accounts/{accountId}/messages",
      "/api/mail/accounts/{accountId}/messages/actions",
      "/api/mail/accounts/{accountId}/messages/{emailId}/reply",
      "/api/mail/accounts/{accountId}/messages/{messageId}/appointments",
      "/api/mail/accounts/{accountId}/messages/{messageId}/appointments/outcome",
      "/api/mail/accounts/{accountId}/messages/{messageId}/content",
      "/api/mail/accounts/{accountId}/messages/{messageId}/invitation",
      "/api/mail/accounts/{accountId}/messages/{messageId}/invitation/answer",
      "/api/mail/accounts/{accountId}/messages/{messageId}/links",
      "/api/mail/accounts/{accountId}/messages/{messageId}/render",
      "/api/mail/accounts/{accountId}/recipients",
      "/api/mail/accounts/{accountId}/send",
      "/api/mail/accounts/{accountId}/threads/{threadId}",
      "/api/mail/conversations",
      "/api/mail/conversations/{key}/messages",
      "/api/mail/conversations/{key}/pin",
      "/api/mail/conversations/{key}/snooze",
      "/api/mail/inboxes/messages",
      "/api/meta/entities",
      "/api/meta/entities/{id}",
      "/api/meta/fields",
      "/api/meta/fields/{id}",
      "/api/meta/pipelines",
      "/api/meta/pipelines/{id}",
      "/api/meta/schema/{entity}",
      "/api/meta/stages",
      "/api/meta/stages/{id}",
      "/api/meta/views",
      "/api/meta/views/{id}",
      "/api/notifications",
      "/api/notifications/read-all",
      "/api/notifications/{id}/read",
      "/api/oauth/grants",
      "/api/oauth/grants/{id}",
      "/api/objects",
      "/api/objects/{key}",
      "/api/objects/{key}/records",
      "/api/objects/{key}/records/{id}",
      "/api/people",
      "/api/phones/account",
      "/api/phones/app-passwords/{accountId}",
      "/api/phones/app-passwords/{accountId}/{passwordId}",
      "/api/products",
      "/api/products/{id}",
      "/api/push/prefs",
      "/api/push/public-key",
      "/api/push/subscriptions",
      "/api/push/test",
      "/api/quotes",
      "/api/quotes/{id}",
      "/api/quotes/{id}/pdf",
      "/api/reports/forecast",
      "/api/search",
      "/api/search/messaging",
      "/api/sequences",
      "/api/sequences/enrollments",
      "/api/sequences/enrollments/{id}",
      "/api/sequences/{id}",
      "/api/sequences/{id}/enroll",
      "/api/settings/accounts/{accountId}/auto-reply",
      "/api/settings/accounts/{accountId}/filters",
      "/api/settings/accounts/{accountId}/filters/{filterId}",
      "/api/settings/accounts/{accountId}/identities/{identityId}/signature",
      "/api/settings/sessions",
      "/api/settings/sessions/{id}",
      "/api/sync/reconcile",
      "/api/sync/repair",
      "/api/sync/status",
      "/api/undo/{auditId}",
      "/api/users/{id}/revoke-access",
      "/api/vitals",
      "/api/{entity}",
      "/api/{entity}/{id}",
      "/auth/logout",
      "/auth/session",
      "/auth/tokens",
      "/auth/tokens/{id}",
      "/healthz",
      "/mcp",
      "/openapi.json",
    ]);
    expect(Object.keys(doc.paths["/api/{entity}"]).sort()).toEqual([
      "get",
      "post",
    ]);
    expect(Object.keys(doc.paths["/api/{entity}/{id}"]).sort()).toEqual([
      "delete",
      "get",
      "patch",
    ]);
  });
});

describe("declared security", () => {
  type Operation = { security?: Record<string, unknown>[] };
  // The ICS feed (CA6) is public: its secret token in the path is the credential.
  // The booking link (CAL-2) is public the same way, rate-limited and free/busy only.
  const PUBLIC = [
    "/api/auth/login",
    "/api/booking/{token}",
    "/api/booking/{token}/book",
    "/api/feeds/ics/{token}/calendar.ics",
    "/healthz",
    "/openapi.json",
  ];

  async function operations() {
    const app = await fresh();
    const doc = (
      await app.inject({ method: "GET", url: "/openapi.json" })
    ).json();
    const ops: { path: string; method: string; security: string[] }[] = [];
    for (const [path, item] of Object.entries(doc.paths)) {
      for (const [method, op] of Object.entries(item as object)) {
        const security = (op as Operation).security ?? doc.security ?? [];
        ops.push({ path, method, security: security.flatMap(Object.keys) });
      }
    }
    return { doc, ops };
  }

  it("declares a bearer scheme and a session cookie scheme", async () => {
    const { doc } = await operations();
    expect(doc.components.securitySchemes.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    expect(doc.components.securitySchemes.cookieAuth).toMatchObject({
      type: "apiKey",
      in: "cookie",
    });
  });

  it("requires credentials on every operation except the public ones", async () => {
    const { ops } = await operations();
    const open = ops.filter((o) => o.security.length === 0).map((o) => o.path);
    expect([...new Set(open)].sort()).toEqual(PUBLIC);
  });

  it("accepts a bearer token on /api and only the cookie on token management", async () => {
    const { ops } = await operations();
    for (const o of ops.filter(
      (o) => !PUBLIC.includes(o.path) && o.path.startsWith("/api"),
    )) {
      expect(o.security.sort(), `${o.method} ${o.path}`).toEqual([
        "bearerAuth",
        "cookieAuth",
      ]);
    }
    for (const o of ops.filter((o) => o.path.startsWith("/auth/tokens"))) {
      expect(o.security, `${o.method} ${o.path}`).toEqual(["cookieAuth"]);
    }
  });
});

describe("schema contract", () => {
  it("every route of the real app declares its schemas", async () => {
    const app = await fresh();
    await app.ready();
    expect(app.routeTable.length).toBeGreaterThan(5);
    expect(findSchemaViolations(app.routeTable)).toEqual([]);
  });

  it("fails when a route is registered without a schema (fixture route)", async () => {
    const app = await fresh();
    app.get("/fixture-no-schema", async () => ({ ok: true }));
    await app.ready();
    expect(findSchemaViolations(app.routeTable)).toEqual([
      "GET /fixture-no-schema: no response schema",
    ]);
  });

  it("fails when a route with a path parameter or a body lacks those schemas", async () => {
    const app = await fresh();
    app.post(
      "/fixture/:id",
      { schema: { response: { 200: z.object({}) } } },
      async () => ({}),
    );
    await app.ready();
    expect(findSchemaViolations(app.routeTable)).toEqual([
      "POST /fixture/:id: path parameter without params schema",
      "POST /fixture/:id: no body schema",
    ]);
  });
});
