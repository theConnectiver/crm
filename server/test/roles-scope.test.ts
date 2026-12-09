import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  ROLE_CHECKED_POLICIES,
  ROUTE_REQUIREMENTS,
  UNCHECKED_POLICIES,
  isEntityRoute,
} from "../src/auth/roles.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// CRM-7 review: scoping (own / team) is applied by the generic records routes
// only, so every other route that reads or changes records requires the scope
// "all", and writes and sends require the write right.

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    const id = (
      db.prepare("select id from users where email = ?").get(email) as {
        id: number;
      }
    ).id;
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  addUser("root", "super-admin");
  const a = addUser("a", "user");
  await app.ready();
  const giveRole = (permissions: object) => {
    const roleId = Number(
      db
        .prepare(
          "insert into roles (name, permissions, created_at) values (?, ?, 0)",
        )
        .run(`r${Math.random()}`, JSON.stringify(permissions)).lastInsertRowid,
    );
    db.prepare("update users set role_id = ? where id = ?").run(roleId, a.id);
  };
  return { app, db, a, giveRole };
}

type Call = { method: "GET" | "POST" | "PUT" | "DELETE"; url: string };
const OWNER_BLIND_ROUTES: Call[] = [
  { method: "GET", url: "/api/search?q=x" },
  { method: "GET", url: "/api/search/messaging?q=x" },
  { method: "GET", url: "/api/people" },
  { method: "GET", url: "/api/activity" },
  { method: "GET", url: "/api/reports/forecast" },
  { method: "GET", url: "/api/contacts/1/timeline" },
  { method: "GET", url: "/api/contacts/1/compose-context" },
  { method: "GET", url: "/api/companies/1/hub" },
  { method: "GET", url: "/api/attachments/1" },
  { method: "GET", url: "/api/sync/status" },
  { method: "POST", url: "/api/sync/reconcile" },
  { method: "POST", url: "/api/sync/repair" },
  { method: "POST", url: "/api/contacts/merge" },
  { method: "POST", url: "/api/contacts/1/messages" },
];

describe("a member limited to own or team rows", () => {
  it.each(["own", "team"] as const)(
    "gets 403 from every route that does not filter by owner (scope %s)",
    async (scope) => {
      const { app, a, giveRole } = await setup();
      giveRole({ "*": { read: scope, write: scope, delete: scope } });
      for (const { method, url } of OWNER_BLIND_ROUTES) {
        const res = await app.inject({
          method,
          url,
          headers: a.headers,
          ...(method === "POST" ? { payload: {} } : {}),
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
    },
  );

  it("every owner-blind route is in the requirement table", () => {
    for (const { method, url } of OWNER_BLIND_ROUTES) {
      const pattern = url
        .split("?")[0]!
        .replace(/\/\d+/g, "/:x")
        .replace(/:x/g, ":");
      const known = Object.keys(ROUTE_REQUIREMENTS).some(
        (key) => key.replace(/:\w+/g, ":") === `${method} ${pattern}`,
      );
      expect(known, `${method} ${url}`).toBe(true);
    }
  });

  it("a read-only grant over all rows cannot send a message or merge contacts", async () => {
    const { app, a, giveRole } = await setup();
    giveRole({ "*": { read: "all" } });
    for (const call of [
      { method: "POST", url: "/api/contacts/1/messages" },
      { method: "POST", url: "/api/contacts/merge" },
      { method: "POST", url: "/api/sync/repair" },
    ] as const) {
      const res = await app.inject({
        ...call,
        headers: a.headers,
        payload: {},
      });
      expect(res.statusCode, call.url).toBe(403);
    }
    const read = await app.inject({
      method: "GET",
      url: "/api/people",
      headers: a.headers,
    });
    expect(read.statusCode).not.toBe(403);
  });

  it("is refused approving or rejecting pending actions, but keeps its own mailbox routes", async () => {
    const { app, a, giveRole } = await setup();
    giveRole({});
    for (const action of ["approve", "reject"]) {
      const res = await app.inject({
        method: "POST",
        url: `/api/approvals/1/${action}`,
        headers: a.headers,
        payload: {},
      });
      expect(res.statusCode, action).toBe(403);
    }
    const mailbox = await app.inject({
      method: "GET",
      url: "/api/mail/accounts",
      headers: a.headers,
    });
    expect(mailbox.statusCode).toBe(200);
  });
});

describe("role classification of the whole route registry", () => {
  it("puts every user-facing route under a role-checked policy, a table entry, or a documented exemption", async () => {
    const { app } = await setup();
    const open = new Set([...ROLE_CHECKED_POLICIES, ...UNCHECKED_POLICIES]);
    const bad = app.routeTable
      .filter(({ method }) => method !== "HEAD" && method !== "OPTIONS")
      .filter(({ config }) => {
        const policy = config?.policy;
        if (policy === undefined) return false; // allowlisted: route-registry.test.ts
        return (
          !open.has(policy) &&
          !policy.startsWith("super-admin") &&
          !["ics-feed-token", "booking-token"].includes(policy)
        );
      })
      .map(({ method, url, config }) => `${method} ${url} (${config?.policy})`);
    expect(bad).toEqual([]);
    const unclassified = app.routeTable
      .filter(
        ({ method, config }) =>
          method !== "HEAD" &&
          method !== "OPTIONS" &&
          ROLE_CHECKED_POLICIES.includes(config?.policy ?? ""),
      )
      .filter(
        ({ method, url }) =>
          !isEntityRoute(url) && !(`${method} ${url}` in ROUTE_REQUIREMENTS),
      )
      .map(({ method, url }) => `${method} ${url}`);
    expect(unclassified).toEqual([]);
  });

  it("lists in the table only routes that exist", async () => {
    const { app } = await setup();
    const real = new Set(app.routeTable.map((r) => `${r.method} ${r.url}`));
    const ghosts = Object.keys(ROUTE_REQUIREMENTS).filter(
      (key) => !real.has(key),
    );
    expect(ghosts).toEqual([]);
  });
});

describe("/mcp tools go through the same role and scope checks", () => {
  it("a tool call as an own-scoped member is refused like the route it calls", async () => {
    const { app, db, a, giveRole } = await setup();
    giveRole({ "*": { read: "own", write: "own", delete: "own" } });
    const clientId = app.oauth.registerClient({
      clientName: "mcp-roles",
      redirectUris: ["https://client.example/cb"],
    })!.clientId;
    const verifier = "v".repeat(50);
    const code = app.oauth.createGrantWithCode({
      userId: a.id,
      clientId,
      scopes: ["contacts:read", "contacts:write", "deals:read"] as never,
      resource: null,
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      redirectUri: "https://client.example/cb",
      actor: "test",
    });
    const set = app.oauth.exchangeCode({
      code,
      clientId,
      redirectUri: "https://client.example/cb",
      codeVerifier: verifier,
    });
    if (typeof set === "string") throw new Error(set);
    const rpc = async (name: string, args: object) => {
      const res = await app.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${set.accessToken}`,
        },
        payload: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        },
      });
      return (JSON.parse(res.body) as { result: { isError?: boolean } }).result;
    };
    const listed = (
      (
        await app.inject({
          method: "POST",
          url: "/mcp",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${set.accessToken}`,
          },
          payload: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
        })
      ).json() as { result: { tools: { name: string }[] } }
    ).result.tools.map((t) => t.name);
    const blind = listed.filter((n) =>
      /search|forecast|people|activity/.test(n),
    );
    expect(blind.length).toBeGreaterThan(0);
    for (const name of blind) {
      const result = await rpc(name, {});
      expect(result.isError, name).toBe(true);
    }
    // Same user with the scope "all": the same tools are no longer refused.
    db.prepare(
      "update roles set permissions = ? where id = (select role_id from users where id = ?)",
    ).run(JSON.stringify({ "*": { read: "all" } }), a.id);
    const open = await rpc(blind[0]!, {});
    expect(JSON.stringify(open)).not.toMatch(/role does not allow/);
  });
});
