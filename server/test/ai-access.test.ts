import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { testConfig } from "./helpers.ts";
import { buildApp } from "../src/app.ts";
import { openDatabase } from "../src/db/open.ts";
import { migrate } from "../src/db/migrate.ts";

const SAME_SITE = { "sec-fetch-site": "same-origin" };
const BASE = "/api/admin/ai-access";

async function boot() {
  const lines: string[] = [];
  const config = testConfig({ API_PUBLIC_URL: "https://crm.example.test/" });
  const db = openDatabase(config.databasePath);
  migrate(db);
  const app = await buildApp({
    config,
    db,
    logSink: (l) => lines.push(String(l)),
    rateLimits: { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  });
  const user = (n: string, role: "user" | "super-admin") => {
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, `${n}@example.test`, role);
    const token = app.sessions.create({
      subject: `acc-${n}`,
      email: `${n}@example.test`,
    });
    return { cookie: `${SESSION_COOKIE}=${token}`, ...SAME_SITE };
  };
  return {
    app,
    db,
    lines,
    root: user("root", "super-admin"),
    plain: user("a", "user"),
  };
}

type Env = Awaited<ReturnType<typeof boot>>;
const create = async (
  e: Env,
  payload: object,
): Promise<{ id: number; token: string }> => {
  const res = await e.app.inject({
    method: "POST",
    url: `${BASE}/keys`,
    headers: e.root,
    payload,
  });
  expect(res.statusCode).toBe(201);
  return res.json();
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe("AI access", () => {
  it("returns the secret once and never stores or logs it", async () => {
    const e = await boot();
    const { token } = await create(e, { name: "agent", scope: "write" });
    expect(token).toMatch(/^crm_/);
    const list = await e.app.inject({
      method: "GET",
      url: `${BASE}/keys`,
      headers: e.root,
    });
    expect(list.body).not.toContain(token);
    const dump = JSON.stringify([
      e.db.prepare("select * from api_tokens").all(),
      e.db.prepare("select * from audit_log").all(),
    ]);
    expect(dump).not.toContain(token);
    expect(e.lines.join("\n")).not.toContain(token);
    await e.app.close();
  });

  it("answers 401 for a revoked key", async () => {
    const e = await boot();
    const { id, token } = await create(e, { name: "k", scope: "read" });
    const ok = await e.app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(token),
    });
    expect(ok.statusCode).toBe(200);
    const del = await e.app.inject({
      method: "DELETE",
      url: `${BASE}/keys/${id}`,
      headers: e.root,
    });
    expect(del.statusCode).toBe(204);
    const after = await e.app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(token),
    });
    expect(after.statusCode).toBe(401);
    await e.app.close();
  });

  it("shows the actions of a key in the log", async () => {
    const e = await boot();
    const { id, token } = await create(e, { name: "k", scope: "write" });
    const made = await e.app.inject({
      method: "POST",
      url: "/api/companies",
      headers: bearer(token),
      payload: { name: "Acme" },
    });
    expect(made.statusCode).toBe(201);
    const log = await e.app.inject({
      method: "GET",
      url: `${BASE}/log?key=${id}`,
      headers: e.root,
    });
    const rows = log.json() as { actor: string; entity: string }[];
    expect(rows.map((r) => r.entity).sort()).toEqual([
      "api_tokens",
      "companies",
    ]);
    expect(rows.find((r) => r.entity === "companies")!.actor).toBe(
      `token:${id}`,
    );
    await e.app.close();
  });

  it("refuses a key limited to one domain on another domain (403)", async () => {
    const e = await boot();
    const { token } = await create(e, {
      name: "k",
      scope: "write",
      domains: ["companies"],
    });
    const own = await e.app.inject({
      method: "GET",
      url: "/api/companies",
      headers: bearer(token),
    });
    expect(own.statusCode).toBe(200);
    for (const url of [
      "/api/contacts",
      "/api/deals/1",
      "/api/search?q=a",
      "/api/activity",
      "/api/attachments?entity=companies&record_id=1",
    ]) {
      const res = await e.app.inject({
        method: "GET",
        url,
        headers: bearer(token),
      });
      expect(res.statusCode, url).toBe(403);
    }
    await e.app.close();
  });

  it("refuses to limit a key to search, activity or attachments (400)", async () => {
    const e = await boot();
    for (const domain of ["search", "activity", "attachments"]) {
      const res = await e.app.inject({
        method: "POST",
        url: `${BASE}/keys`,
        headers: e.root,
        payload: { name: "x", scope: "read", domains: [domain] },
      });
      expect(res.statusCode, domain).toBe(400);
    }
    await e.app.close();
  });

  it("is reserved to the super-admin and refuses unknown fields", async () => {
    const e = await boot();
    const routes: [string, string][] = [
      ["GET", BASE],
      ["GET", `${BASE}/keys`],
      ["POST", `${BASE}/keys`],
      ["DELETE", `${BASE}/keys/1`],
      ["GET", `${BASE}/log`],
    ];
    const { token } = await create(e, { name: "k", scope: "write" });
    for (const [method, url] of routes) {
      const anon = await e.app.inject({ method: method as "GET", url });
      expect(anon.statusCode, `anon ${method} ${url}`).toBe(401);
      const plain = await e.app.inject({
        method: method as "GET",
        url,
        headers: e.plain,
        payload: method === "POST" ? { name: "x", scope: "read" } : undefined,
      });
      expect(plain.statusCode, `user ${method} ${url}`).toBe(403);
      const viaToken = await e.app.inject({
        method: method as "GET",
        url,
        headers: bearer(token),
      });
      expect(viaToken.statusCode, `token ${method} ${url}`).toBe(401);
    }
    const extra = await e.app.inject({
      method: "POST",
      url: `${BASE}/keys`,
      headers: e.root,
      payload: { name: "x", scope: "read", admin: true },
    });
    expect(extra.statusCode).toBe(400);
    const bad = await e.app.inject({
      method: "POST",
      url: `${BASE}/keys`,
      headers: e.root,
      payload: { name: "x", scope: "read", domains: ["nope"] },
    });
    expect(bad.statusCode).toBe(400);
    await e.app.close();
  });

  it("gives the API address from configuration", async () => {
    const e = await boot();
    const res = await e.app.inject({
      method: "GET",
      url: BASE,
      headers: e.root,
    });
    expect(res.json().apiUrl).toBe("https://crm.example.test");
    await e.app.close();
  });
});
