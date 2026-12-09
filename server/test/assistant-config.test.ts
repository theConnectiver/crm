import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { ASSISTANT_SCOPES } from "../src/settings/assistant.ts";
import { testConfig } from "./helpers.ts";
import { buildApp } from "../src/app.ts";
import { openDatabase } from "../src/db/open.ts";
import { migrate } from "../src/db/migrate.ts";

const SAME_SITE = { "sec-fetch-site": "same-origin" };
const URL_ = "/api/admin/assistant-config";
const KEY = "sk-local-very-secret-value-123";

async function boot() {
  const lines: string[] = [];
  const config = testConfig();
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
    root: user("root", "super-admin"),
    plain: user("a", "user"),
  };
}

const valid = {
  endpointUrl: "http://assistant.local:8080/v1",
  apiKey: KEY,
  allowedScopes: ["contacts:read", "tasks:write"],
  enabled: true,
};

describe("assistant config", () => {
  it("never echoes the key: save, read and audit expose only keySet", async () => {
    const e = await boot();
    const put = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: valid,
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toMatchObject({ keySet: true, enabled: true });
    const get = await e.app.inject({ url: URL_, headers: e.root });
    expect(get.json()).toMatchObject({
      endpointUrl: valid.endpointUrl,
      keySet: true,
      allowedScopes: valid.allowedScopes,
    });
    const audit = JSON.stringify(e.db.prepare("select * from audit_log").all());
    for (const text of [put.body, get.body, audit]) {
      expect(text).not.toContain(KEY);
    }
    const stored = e.db
      .prepare("select key_sealed from assistant_config")
      .get() as { key_sealed: string };
    expect(stored.key_sealed).not.toContain(KEY);
  });

  it("keeps the stored key when apiKey is omitted and clears it on request", async () => {
    const e = await boot();
    await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: valid,
    });
    const kept = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, apiKey: undefined, enabled: false },
    });
    expect(kept.json()).toMatchObject({ keySet: true, enabled: false });
    const cleared = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, apiKey: undefined, clearKey: true, enabled: false },
    });
    expect(cleared.json()).toMatchObject({ keySet: false });
  });

  it("lets the super-admin disable the assistant and refuses enabling without a key", async () => {
    const e = await boot();
    const noKey = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, apiKey: undefined },
    });
    expect(noKey.statusCode).toBe(400);
    await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: valid,
    });
    const off = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, apiKey: undefined, enabled: false },
    });
    expect(off.json()).toMatchObject({ enabled: false });
  });

  it("refuses scopes outside the fixed list, mail:read included", async () => {
    const e = await boot();
    expect(ASSISTANT_SCOPES).not.toContain("mail:read");
    for (const scope of [
      "mail:read",
      "mail:send",
      "admin:read",
      "delete",
      "x",
    ]) {
      const res = await e.app.inject({
        method: "PUT",
        url: URL_,
        headers: e.root,
        payload: { ...valid, allowedScopes: [scope] },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("refuses an endpoint that is not an http(s) URL without credentials", async () => {
    const e = await boot();
    for (const endpointUrl of [
      "ftp://x.test",
      "not a url",
      "http://u:p@x.test",
    ]) {
      const res = await e.app.inject({
        method: "PUT",
        url: URL_,
        headers: e.root,
        payload: { ...valid, endpointUrl },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it("denies non-admins and anonymous callers on read and write", async () => {
    const e = await boot();
    const get = await e.app.inject({ url: URL_, headers: e.plain });
    const put = await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.plain,
      payload: valid,
    });
    const anon = await e.app.inject({ url: URL_, headers: SAME_SITE });
    expect(get.statusCode).toBe(403);
    expect(put.statusCode).toBe(403);
    expect(anon.statusCode).toBe(401);
    const row = e.db
      .prepare("select enabled, key_sealed from assistant_config")
      .get();
    expect(row).toEqual({ enabled: 0, key_sealed: null });
  });
});

describe("assistant connection test and disable gate", () => {
  it("refuses to start work while disabled and allows it once enabled", async () => {
    const e = await boot();
    const start = () =>
      e.app.inject({ method: "POST", url: `${URL_}/start`, headers: e.root });
    expect((await start()).statusCode).toBe(409);
    await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: valid,
    });
    expect((await start()).statusCode).toBe(200);
    await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, apiKey: undefined, enabled: false },
    });
    expect((await start()).statusCode).toBe(409);
  });

  it("reports ok or the error of the test without echoing the key; super-admin only", async () => {
    const e = await boot();
    const test = (headers = e.root) =>
      e.app.inject({ method: "POST", url: `${URL_}/test`, headers });
    expect((await test()).json()).toMatchObject({ ok: false });
    expect((await test(e.plain)).statusCode).toBe(403);
    await e.app.inject({
      method: "PUT",
      url: URL_,
      headers: e.root,
      payload: { ...valid, endpointUrl: "http://127.0.0.1:1/v1" },
    });
    const res = await test();
    expect(res.json()).toMatchObject({
      ok: false,
      error: "The model could not be reached.",
    });
    expect(res.body).not.toContain(KEY);
  });
});
