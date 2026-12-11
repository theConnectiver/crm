import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { makeContactsApp } from "./contacts-helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeContactsApp>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const REDIRECT = "http://127.0.0.1:8765/callback";
const FORM = { "content-type": "application/x-www-form-urlencoded" };
const form = (data: Record<string, string | string[]>) =>
  new URLSearchParams(
    Object.entries(data).flatMap(([k, v]) =>
      ([] as string[]).concat(v).map((x): [string, string] => [k, x]),
    ),
  ).toString();

async function setup() {
  ctx = await makeContactsApp();
  const { app, a } = ctx;
  const reg = await app.inject({
    method: "POST",
    url: "/oauth/register",
    payload: { client_name: "AI client", redirect_uris: [REDIRECT] },
  });
  const clientId = reg.json().client_id as string;
  const origin = (
    await app.inject({ url: "/.well-known/oauth-authorization-server" })
  ).json().issuer as string;

  async function authorize(resource?: string) {
    const verifier = randomBytes(32).toString("base64url");
    const query = form({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: "code",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      scope: "contacts:write",
      ...(resource === undefined ? {} : { resource }),
    });
    const page = await app.inject({
      method: "GET",
      url: `/oauth/authorize?${query}`,
      headers: a.headers,
    });
    if (page.statusCode !== 200) return { page, code: undefined, verifier };
    const consent = await app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { ...a.headers, ...FORM },
      payload: `${query}&${form({ decision: "allow", grant: ["contacts:write"] })}`,
    });
    const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(
      consent.body,
    )![1]!;
    const code = new URL(target.replaceAll("&amp;", "&")).searchParams.get(
      "code",
    )!;
    return { page, code, verifier };
  }
  const token = (data: Record<string, string>) =>
    app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: FORM,
      payload: form({ client_id: clientId, ...data }),
    });
  const login = async (resource?: string, tokenResource?: string) => {
    const { code, verifier } = await authorize(resource);
    return token({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      ...(tokenResource === undefined ? {} : { resource: tokenResource }),
    });
  };
  const mcp = (bearer: string) =>
    app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${bearer}`,
      },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
  const api = (bearer: string) =>
    app.inject({
      method: "GET",
      url: "/api/contacts",
      headers: { authorization: `Bearer ${bearer}` },
    });
  return { app, ctx, origin, authorize, token, login, mcp, api };
}

describe("OAuth resource indicator (RFC 8707)", () => {
  it("refuses an authorization request for another resource with invalid_target", async () => {
    const { authorize } = await setup();
    const { page } = await authorize("https://elsewhere.example/mcp");
    expect(page.statusCode).toBe(302);
    expect(page.headers.location).toContain("error=invalid_target");
  });

  it("refuses a token request for another resource with invalid_target", async () => {
    const { login } = await setup();
    const res = await login(undefined, "https://elsewhere.example/mcp");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_target");
  });

  it("refuses a resource with a fragment", async () => {
    const { login, origin } = await setup();
    const res = await login(undefined, `${origin}/mcp#x`);
    expect(res.json().error).toBe("invalid_target");
  });

  it("serves /mcp and the API with no resource (the whole server)", async () => {
    const { login, origin, mcp, api } = await setup();
    for (const resource of [origin, undefined]) {
      const res = await login(resource, resource);
      expect(res.statusCode, String(resource)).toBe(200);
      const access = res.json().access_token as string;
      expect((await mcp(access)).statusCode).toBe(200);
      expect((await api(access)).statusCode).toBe(200);
    }
  });

  it("binds a token to /mcp (with or without a trailing slash): /mcp only, not the direct API", async () => {
    const { login, origin, mcp, api } = await setup();
    for (const resource of [`${origin}/mcp`, `${origin}/mcp/`]) {
      const res = await login(resource, resource);
      expect(res.statusCode, resource).toBe(200);
      const access = res.json().access_token as string;
      expect((await mcp(access)).statusCode).toBe(200);
      expect((await api(access)).statusCode).toBe(401);
    }
  });

  it("keeps a /mcp-bound grant on /mcp, tells the client how to reach /api, and a re-consent with resource=/api works", async () => {
    const { login, origin, mcp, api } = await setup();
    const old = (await login(`${origin}/mcp`, `${origin}/mcp`)).json()
      .access_token as string;
    expect((await mcp(old)).statusCode).toBe(200);
    const denied = await api(old);
    expect(denied.statusCode).toBe(401);
    expect(denied.headers["www-authenticate"]).toContain(
      `resource=${origin}/api`,
    );
    const fresh = (await login(`${origin}/api`, `${origin}/api`)).json()
      .access_token as string;
    expect((await api(fresh)).statusCode).toBe(200);
    expect((await mcp(fresh)).statusCode).toBe(401);
  });

  it("keeps a legacy grant with no stored resource serving both surfaces", async () => {
    const { login, mcp, api, ctx: c } = await setup();
    const access = (await login()).json().access_token as string;
    for (const table of ["oauth_grants", "oauth_tokens"]) {
      c.db.prepare(`update ${table} set resource = null`).run();
    }
    expect((await mcp(access)).statusCode).toBe(200);
    expect((await api(access)).statusCode).toBe(200);
  });

  it("refuses on /mcp and on the API a token bound to another audience", async () => {
    const { login, mcp, api, ctx: c } = await setup();
    const access = (await login()).json().access_token as string;
    for (const table of ["oauth_grants", "oauth_tokens"]) {
      c.db
        .prepare(`update ${table} set resource = ?`)
        .run("https://elsewhere.example/mcp");
    }
    const m = await mcp(access);
    expect(m.statusCode).toBe(401);
    expect(m.headers["www-authenticate"]).toMatch(/resource_metadata=/);
    const r = await api(access);
    expect(r.statusCode).toBe(401);
    expect(r.headers["www-authenticate"]).toMatch(/resource_metadata=/);
  });

  it("lets a refresh keep or narrow the audience but not widen it", async () => {
    const { login, token, origin, mcp } = await setup();
    const first = (await login(origin)).json();
    const narrowed = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      resource: `${origin}/mcp`,
    });
    expect(narrowed.statusCode).toBe(200);
    expect((await mcp(narrowed.json().access_token)).statusCode).toBe(200);
    const widened = await token({
      grant_type: "refresh_token",
      refresh_token: narrowed.json().refresh_token,
      resource: origin,
    });
    expect(widened.statusCode).toBe(400);
    expect(widened.json().error).toBe("invalid_target");
  });
});
