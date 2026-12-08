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
const SCOPES = "contacts:write companies:write mail:read calendar:read delete";

describe("MCP over OAuth, end to end", () => {
  it("runs the whole journey: consent, tools, held delete, approval, undo, rotation, revoke", async () => {
    ctx = await makeContactsApp();
    const { app, db, a } = ctx;

    // Register a client and authorize with a browser session.
    const reg = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "AI client", redirect_uris: [REDIRECT] },
    });
    expect(reg.statusCode).toBe(201);
    const clientId = reg.json().client_id as string;
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const authQuery = form({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "s1",
      scope: SCOPES,
    });
    const page = await app.inject({
      method: "GET",
      url: `/oauth/authorize?${authQuery}`,
      headers: a.headers,
    });
    expect(page.statusCode).toBe(200);
    const consent = await app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { ...a.headers, ...FORM },
      payload: `${authQuery}&${form({ decision: "allow", grant: SCOPES.split(" ") })}`,
    });
    expect(consent.statusCode).toBe(200);
    const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(
      consent.body,
    )![1]!;
    const code = new URL(target.replaceAll("&amp;", "&")).searchParams.get(
      "code",
    )!;

    const exchange = (data: Record<string, string>) =>
      app.inject({
        method: "POST",
        url: "/oauth/token",
        headers: FORM,
        payload: form({ client_id: clientId, ...data }),
      });
    const first = await exchange({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    expect(first.statusCode).toBe(200);
    let access = first.json().access_token as string;
    const refresh = first.json().refresh_token as string;

    let id = 0;
    const rpc = (method: string, params: unknown = {}, token = access) =>
      app.inject({
        method: "POST",
        url: "/mcp",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${token}`,
        },
        payload: { jsonrpc: "2.0", id: ++id, method, params },
      });
    const call = async (name: string, args: unknown = {}) =>
      (
        (await rpc("tools/call", { name, arguments: args })).json() as {
          result: any;
        }
      ).result;

    // MCP initialize and tool discovery.
    const init = await rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(init.statusCode).toBe(200);
    const list = (await rpc("tools/list")).json().result.tools as {
      name: string;
    }[];
    const names = new Set(list.map((t) => t.name));
    for (const prefix of ["mail_", "calendar_", "contacts_"]) {
      expect(
        [...names].some((n) => n.startsWith(prefix)),
        prefix,
      ).toBe(true);
    }
    for (const n of ["approvals_list", "approvals_get", "undo"]) {
      expect(names.has(n), n).toBe(true);
    }
    expect(names.has("approvals_approve")).toBe(false);
    expect(names.has("approvals_reject")).toBe(false);

    // Create then read a contact; read mail.
    const created = await call("contacts_create", {
      body: { first_name: "Grace", last_name: "Hopper" },
    });
    expect(created.structuredContent.status).toBe(201);
    const contactId = created.structuredContent.data.id as number;
    const got = await call("contacts_get", { id: contactId });
    expect(got.structuredContent.data.first_name).toBe("Grace");
    const mail = await call("mail_accounts_list");
    expect(mail.isError).toBeUndefined();

    // Undo of a create needs the delete scope (granted): the contact goes away.
    const company = await call("companies_create", { body: { name: "Acme" } });
    const companyId = company.structuredContent.data.id as number;
    const createAudit = db
      .prepare(
        "select id from audit_log where entity = 'companies' and record_id = ? and action = 'create'",
      )
      .get(companyId) as { id: number };
    const undone = await call("undo", { auditId: createAudit.id, body: {} });
    expect(undone.structuredContent.pendingApproval).toBe(true);
    expect(
      db.prepare("select 1 from companies where id = ?").get(companyId),
    ).toBeDefined();
    const undoApproved = await app.inject({
      method: "POST",
      url: `/api/approvals/${undone.structuredContent.pendingActionId}/approve`,
      headers: a.headers,
    });
    expect(undoApproved.json().status).toBe("executed");
    expect(
      db.prepare("select 1 from companies where id = ?").get(companyId),
    ).toBeUndefined();

    // A delete is held and says so, with the pending id.
    const held = await call("contacts_delete", { id: contactId });
    expect(held.isError).toBeUndefined();
    expect(held.structuredContent.pendingApproval).toBe(true);
    const pendingId = held.structuredContent.pendingActionId as number;
    expect(held.content[0].text).toMatch(/awaits|approval|NOT executed/i);
    expect(held.content[0].text).toContain(String(pendingId));
    expect(
      db.prepare("select 1 from contact_refs where id = ?").get(contactId),
    ).toBeDefined();
    const pending = await call("approvals_get", { id: pendingId });
    expect(pending.structuredContent.data.status).toBe("pending");
    expect(pending.structuredContent.data.userId).toBeTypeOf("number");

    // The OAuth token cannot decide; the user's session can, and the contact goes.
    const refused = await app.inject({
      method: "POST",
      url: `/api/approvals/${pendingId}/approve`,
      headers: { authorization: `Bearer ${access}` },
    });
    expect(refused.statusCode).toBe(403);
    // The access token may expire before the human approves: replay still works.
    db.prepare(
      "update oauth_tokens set expires_at = 1 where kind = 'access'",
    ).run();
    const approved = await app.inject({
      method: "POST",
      url: `/api/approvals/${pendingId}/approve`,
      headers: a.headers,
    });
    expect(approved.statusCode).toBe(200);
    expect(approved.json().status).toBe("executed");
    expect(
      db.prepare("select 1 from contact_refs where id = ?").get(contactId),
    ).toBeUndefined();

    // Refresh rotation: a new pair works, the old refresh token is a replay.
    const rotated = await exchange({
      grant_type: "refresh_token",
      refresh_token: refresh,
    });
    expect(rotated.statusCode).toBe(200);
    access = rotated.json().access_token as string;
    expect(rotated.json().refresh_token).not.toBe(refresh);
    expect(
      (await exchange({ grant_type: "refresh_token", refresh_token: refresh }))
        .statusCode,
    ).toBe(400);

    // The replay of a reuse revokes the grant: /mcp now refuses the token.
    const after = await rpc("tools/list");
    expect(after.statusCode).toBe(401);
  });

  it("refuses to replay an approved action after the grant is revoked, and /mcp answers 401", async () => {
    ctx = await makeContactsApp();
    const { app, db, a } = ctx;
    const reg = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "AI client", redirect_uris: [REDIRECT] },
    });
    const clientId = reg.json().client_id as string;
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const scope = "companies:write delete";
    const consent = await app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { ...a.headers, ...FORM },
      payload:
        form({
          client_id: clientId,
          redirect_uri: REDIRECT,
          response_type: "code",
          code_challenge: challenge,
          code_challenge_method: "S256",
          scope,
        }) + `&${form({ decision: "allow", grant: scope.split(" ") })}`,
    });
    const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(
      consent.body,
    )![1]!;
    const code = new URL(target.replaceAll("&amp;", "&")).searchParams.get(
      "code",
    )!;
    const tokens = (
      await app.inject({
        method: "POST",
        url: "/oauth/token",
        headers: FORM,
        payload: form({
          client_id: clientId,
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT,
          code_verifier: verifier,
        }),
      })
    ).json();
    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    const made = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: bearer,
      payload: { name: "Initech" },
    });
    const companyId = made.json().id as number;
    const held = await app.inject({
      method: "DELETE",
      url: `/api/companies/${companyId}`,
      headers: bearer,
    });
    expect(held.statusCode).toBe(202);

    await app.inject({
      method: "POST",
      url: "/oauth/revoke",
      headers: FORM,
      payload: form({ client_id: clientId, token: tokens.access_token }),
    });
    const mcp = await app.inject({
      method: "POST",
      url: "/mcp",
      headers: {
        ...bearer,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(mcp.statusCode).toBe(401);

    const approved = await app.inject({
      method: "POST",
      url: `/api/approvals/${held.json().pendingActionId}/approve`,
      headers: a.headers,
    });
    expect(approved.json().status).toBe("failed");
    expect(
      db.prepare("select 1 from companies where id = ?").get(companyId),
    ).toBeDefined();
  });
});
