import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { recordBenchRun } from "../src/assistant/review.ts";
import { makeBareApp } from "./helpers.ts";

const ROUTE = "/api/admin/assistant/weekly-review";
const REDIRECT = "http://127.0.0.1:8765/callback";
const SAME_SITE = { "sec-fetch-site": "same-origin" };
const FORM = { "content-type": "application/x-www-form-urlencoded" };
const form = (data: Record<string, string | string[]>) =>
  new URLSearchParams(
    Object.entries(data).flatMap(([k, v]) =>
      ([] as string[]).concat(v).map((x): [string, string] => [k, x]),
    ),
  ).toString();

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
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return { email, headers: { cookie, ...SAME_SITE } };
  };
  await app.ready();
  return {
    app,
    db,
    user: addUser("a", "user"),
    root: addUser("root", "super-admin"),
  };
}

/** Obtains a real OAuth access token (register, consent, code exchange) for `who`. */
async function oauthAccessToken(
  app: FastifyInstance,
  who: { headers: Record<string, string> },
): Promise<string> {
  const reg = await app.inject({
    method: "POST",
    url: "/oauth/register",
    payload: { client_name: "Review test client", redirect_uris: [REDIRECT] },
  });
  const clientId = reg.json().client_id as string;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const scope = "mail:read";
  const query = form({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
    scope,
  });
  const consent = await app.inject({
    method: "POST",
    url: "/oauth/consent",
    headers: { ...who.headers, ...FORM },
    payload: query + "&" + form({ decision: "allow", grant: [scope] }),
  });
  const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(
    consent.body,
  )?.[1];
  const code = new URL(target!.replaceAll("&amp;", "&")).searchParams.get(
    "code",
  )!;
  const exchanged = await app.inject({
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
  });
  return exchanged.json().access_token as string;
}

describe("GET /api/admin/assistant/weekly-review (route)", () => {
  it("refuses a request without a session (401)", async () => {
    const { app } = await setup();
    const res = await app.inject({ method: "GET", url: ROUTE });
    expect(res.statusCode).toBe(401);
  });

  it("refuses a plain user's session (403)", async () => {
    const { app, user } = await setup();
    const res = await app.inject({
      method: "GET",
      url: ROUTE,
      headers: user.headers,
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses an API token (401 or 403)", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("review-try", "write");
    const res = await app.inject({
      method: "GET",
      url: ROUTE,
      headers: { authorization: `Bearer ${token}`, ...SAME_SITE },
    });
    expect([401, 403]).toContain(res.statusCode);
  });

  it("refuses an OAuth access token, even one granted by the super-admin (401 or 403)", async () => {
    const { app, root } = await setup();
    const access = await oauthAccessToken(app, root);
    expect(access).toMatch(/^oat_/);
    const res = await app.inject({
      method: "GET",
      url: ROUTE,
      headers: { authorization: `Bearer ${access}`, ...SAME_SITE },
    });
    expect([401, 403]).toContain(res.statusCode);
  });

  it("returns the review of every account's held actions to the super-admin (200)", async () => {
    const { app, db, root } = await setup();
    const now = Date.now();
    db.prepare(
      `insert into pending_actions (created_at, requester, principal_json, method, url, summary, status, expires_at)
       values (?, 'token:1', '{}', 'POST', '/api/contacts', 'Create task for Camille Martin', 'rejected', ?)`,
    ).run(now - 1000, now + 1000);
    recordBenchRun(
      db,
      {
        classes: [
          {
            taskClass: "find",
            total: 1,
            passed: 1,
            rate: 1,
            threshold: 0.9,
            ok: true,
          },
        ],
        results: [],
        ok: true,
      } as never,
      now - 500,
    );
    const res = await app.inject({
      method: "GET",
      url: ROUTE,
      headers: root.headers,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.to).toBe("number");
    expect(body.from).toBeLessThan(body.to);
    expect(body.held[0]).toMatchObject({
      method: "POST",
      url: "/api/contacts",
      summary: "Create task for Camille Martin",
      status: "rejected",
    });
    expect(body.refused).toHaveLength(1);
    expect(body.bench).toMatchObject({ recorded: 1, flagged: false });
  });
});
