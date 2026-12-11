import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { OAUTH_SCOPES, satisfies, scopeFor } from "../src/oauth/scopes.ts";
import type { RateLimitSettings } from "../src/security/index.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

let current:
  { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

const REDIRECT = "http://127.0.0.1:8765/callback";
const FORM = { "content-type": "application/x-www-form-urlencoded" };
const form = (data: Record<string, string | string[]>) =>
  new URLSearchParams(
    Object.entries(data).flatMap(([k, v]) =>
      ([] as string[]).concat(v).map((x): [string, string] => [k, x]),
    ),
  ).toString();

async function setup(rateLimits?: Partial<RateLimitSettings>) {
  const server = await startFakeMailServer({ accounts: defaultMailAccounts() });
  const { app, db } = await makeBareApp(
    { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000, ...rateLimits },
  );
  current = { app, db, server };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role);
    return {
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  await app.ready();

  const register = async (redirect = REDIRECT) => {
    const res = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "Test client", redirect_uris: [redirect] },
    });
    expect(res.statusCode).toBe(201);
    return res.json().client_id as string;
  };

  const pkce = () => {
    const verifier = randomBytes(32).toString("base64url");
    return {
      verifier,
      challenge: createHash("sha256").update(verifier).digest("base64url"),
    };
  };

  const authQuery = (
    clientId: string,
    challenge: string,
    scope: string,
    extra: Record<string, string> = {},
  ) =>
    form({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      scope,
      ...extra,
    });

  /** Consent as `user` for the given ticked scopes; returns the callback URL. */
  const consent = async (
    user: { headers: Record<string, string> },
    clientId: string,
    challenge: string,
    requested: string,
    ticked: string[],
    decision = "allow",
  ) => {
    const res = await app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { ...user.headers, ...FORM },
      payload:
        authQuery(clientId, challenge, requested) +
        "&" +
        form({ decision, grant: ticked }),
    });
    expect(res.statusCode).toBe(200);
    const target = /http-equiv="refresh" content="0;url=([^"]+)"/.exec(
      res.body,
    )?.[1];
    expect(target).toBeDefined();
    return new URL(target!.replaceAll("&amp;", "&"));
  };

  const token = (data: Record<string, string>) =>
    app.inject({
      method: "POST",
      url: "/oauth/token",
      headers: FORM,
      payload: form({ client_id: clientIdOf.value, ...data }),
    });
  const clientIdOf = { value: "" };

  /** Whole flow: register, consent, exchange. */
  const login = async (
    user: { headers: Record<string, string> },
    requested: string,
    ticked = requested.split(" "),
  ) => {
    const clientId = await register();
    clientIdOf.value = clientId;
    const { verifier, challenge } = pkce();
    const callback = await consent(
      user,
      clientId,
      challenge,
      requested,
      ticked,
    );
    const code = callback.searchParams.get("code")!;
    const res = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    return { clientId, code, verifier, challenge, callback, res };
  };
  const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
  const audit = () =>
    db
      .prepare(
        "select action, entity, cause, actor from audit_log where entity like 'oauth_%' order by id",
      )
      .all() as {
      action: string;
      entity: string;
      cause: string | null;
      actor: string;
    }[];

  return {
    app,
    db,
    a,
    b,
    root,
    register,
    pkce,
    authQuery,
    consent,
    token,
    login,
    bearer,
    audit,
    clientIdOf,
  };
}

describe("discovery", () => {
  it("publishes the authorization server and the protected resource metadata", async () => {
    const { app } = await setup();
    const as = (
      await app.inject({ url: "/.well-known/oauth-authorization-server" })
    ).json();
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(as.token_endpoint).toMatch(/\/oauth\/token$/);
    expect(as.scopes_supported).toEqual([...OAUTH_SCOPES]);
    const pr = (
      await app.inject({ url: "/.well-known/oauth-protected-resource" })
    ).json();
    expect(pr.resource).toBe(`${as.issuer}/mcp`);
    expect(pr.authorization_servers).toEqual([as.issuer]);
    const api = (
      await app.inject({ url: "/.well-known/oauth-protected-resource/api" })
    ).json();
    expect(api.resource).toBe(`${as.issuer}/api`);
  });

  it("serves /openapi.json without credentials, even next to a domain-limited key", async () => {
    const { app } = await setup();
    expect((await app.inject({ url: "/openapi.json" })).statusCode).toBe(200);
    const key = app.tokens.create("limited", "read", ["contacts"]);
    const res = await app.inject({
      url: "/openapi.json",
      headers: { authorization: `Bearer ${key.token}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it("answers 401 with the metadata URL for a missing or unknown bearer", async () => {
    const { app } = await setup();
    for (const headers of [{}, { authorization: "Bearer oat_nope" }]) {
      const res = await app.inject({ url: "/api/contacts", headers });
      expect(res.statusCode).toBe(401);
      expect(res.headers["www-authenticate"]).toMatch(
        /^Bearer (error="invalid_token", )?resource_metadata="http:\/\/[^"]+\/\.well-known\/oauth-protected-resource"$/,
      );
    }
  });
});

describe("dynamic client registration", () => {
  it("accepts https and loopback redirect URIs and refuses the others", async () => {
    const { app } = await setup();
    const post = (redirect_uris: string[]) =>
      app.inject({
        method: "POST",
        url: "/oauth/register",
        payload: { redirect_uris },
      });
    for (const ok of [
      "https://client.example/cb",
      "http://localhost:3000/cb",
      "http://127.0.0.1/cb",
    ]) {
      expect((await post([ok])).statusCode, ok).toBe(201);
    }
    for (const bad of [
      "http://client.example/cb",
      "https://client.example/cb#frag",
      "javascript:alert(1)",
      "https://user:pw@client.example/cb",
      "not a url",
    ]) {
      const res = await post([bad]);
      expect(res.statusCode, bad).toBe(400);
      expect(res.json().error).toBe("invalid_redirect_uri");
    }
    const confidential = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: {
        redirect_uris: ["https://client.example/cb"],
        token_endpoint_auth_method: "client_secret_basic",
      },
    });
    expect(confidential.statusCode).toBe(400);
  });
});

describe("authorization flow", () => {
  it("runs the whole flow: authorize, login, consent, code, tokens, API calls, refresh, revoke", async () => {
    const {
      app,
      a,
      register,
      pkce,
      authQuery,
      consent,
      token,
      bearer,
      audit,
      clientIdOf,
    } = await setup();
    const clientId = await register();
    clientIdOf.value = clientId;
    const { verifier, challenge } = pkce();
    const scope = "contacts:read companies:write mail:read tasks:write";

    // 1. The client sends the browser to /authorize: a same-site hop (the
    //    session cookie is SameSite=Strict) to the consent page.
    const authorize = await app.inject({
      url: `/oauth/authorize?${authQuery(clientId, challenge, scope)}`,
    });
    expect(authorize.statusCode).toBe(200);
    expect(authorize.headers["referrer-policy"]).toBe("no-referrer");
    expect(authorize.body).toContain("url=/oauth/consent?");

    // 2. No session: the consent page sends the user to the existing login.
    const query = authQuery(clientId, challenge, scope);
    const anonymous = await app.inject({ url: `/oauth/consent?${query}` });
    expect(anonymous.statusCode).toBe(302);
    expect(anonymous.headers.location).toBe(
      `/login?next=${encodeURIComponent(`/oauth/consent?${query}`)}`,
    );

    // 3. With the session: the consent page, in French, one box per scope.
    const page = await app.inject({
      url: `/oauth/consent?${query}`,
      headers: a.headers,
    });
    expect(page.statusCode).toBe(200);
    expect(page.headers["content-security-policy"]).toContain("nonce-");
    expect(page.body).toContain("Autoriser");
    expect(page.body).toContain("Refuser");
    expect(page.body.match(/type="checkbox"/g)).toHaveLength(4);
    expect(page.body).toContain("Lire votre messagerie");

    // 4. Consent: the callback carries code, state and issuer.
    const callback = await consent(
      a,
      clientId,
      challenge,
      scope,
      scope.split(" "),
    );
    expect(callback.origin + callback.pathname).toBe(REDIRECT);
    expect(callback.searchParams.get("state")).toBe("xyz");
    expect(callback.searchParams.get("iss")).toBeTruthy();
    const code = callback.searchParams.get("code")!;

    // 5. Code exchange with PKCE.
    const exchanged = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    expect(exchanged.statusCode).toBe(200);
    expect(exchanged.headers["cache-control"]).toBe("no-store");
    const tokens = exchanged.json();
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(900);
    expect(tokens.access_token).toMatch(/^oat_/);
    expect(tokens.refresh_token).toMatch(/^ort_/);
    expect(tokens.scope.split(" ").sort()).toEqual(scope.split(" ").sort());

    // 6. The access token acts as user A.
    const access = bearer(tokens.access_token);
    expect(
      (await app.inject({ url: "/api/contacts", headers: access })).statusCode,
    ).toBe(200);
    const created = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: access,
      payload: { name: "Acme" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().owner_id).toBeDefined();
    const mailboxes = await app.inject({
      url: "/api/mail/accounts/acc-a/mailboxes",
      headers: access,
    });
    expect(mailboxes.statusCode).toBe(200);
    expect(mailboxes.json().length).toBeGreaterThan(0);

    // 7. The code is single use: replaying it fails and ends the grant.
    const replay = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().error).toBe("invalid_grant");
    expect(
      (await app.inject({ url: "/api/contacts", headers: access })).statusCode,
    ).toBe(401);

    expect(
      audit().map((e) => `${e.action} ${e.entity} ${e.cause ?? ""}`.trim()),
    ).toEqual([
      "create oauth_grants",
      "create oauth_tokens",
      "create oauth_tokens",
      "update oauth_grants code_reuse",
    ]);
  });

  it("rotates the refresh token and revokes the whole grant when a spent one is replayed", async () => {
    const { app, a, login, token, bearer, audit } = await setup();
    const { res } = await login(a, "contacts:read mail:read");
    const first = res.json();
    const rotated = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
    });
    expect(rotated.statusCode).toBe(200);
    const second = rotated.json();
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(second.access_token),
        })
      ).statusCode,
    ).toBe(200);
    // The rotation ended the previous access token.
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(first.access_token),
        })
      ).statusCode,
    ).toBe(401);

    // A thief replays the spent refresh token: everything ends.
    const reuse = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
    });
    expect(reuse.statusCode).toBe(400);
    expect(reuse.json().error).toBe("invalid_grant");
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(second.access_token),
        })
      ).statusCode,
    ).toBe(401);
    const next = await token({
      grant_type: "refresh_token",
      refresh_token: second.refresh_token,
    });
    expect(next.statusCode).toBe(400);
    expect(audit().some((e) => e.cause === "refresh_reuse")).toBe(true);
  });

  it("narrows scopes on refresh but never widens them", async () => {
    const { a, login, token } = await setup();
    const { res } = await login(a, "contacts:read mail:read");
    const first = res.json();
    const wider = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      scope: "contacts:read contacts:write",
    });
    expect(wider.json().error).toBe("invalid_scope");
    const narrower = await token({
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      scope: "contacts:read",
    });
    expect(narrower.json().scope).toBe("contacts:read");
  });

  it("enforces the narrowed scope on the new access token and its next rotation", async () => {
    const { app, a, login, token, bearer } = await setup();
    const { res } = await login(a, "contacts:read mail:read");
    const narrowed = (
      await token({
        grant_type: "refresh_token",
        refresh_token: res.json().refresh_token,
        scope: "contacts:read",
      })
    ).json();
    const headers = bearer(narrowed.access_token);
    expect(
      (await app.inject({ url: "/api/contacts", headers })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: "/api/mail/accounts", headers })).statusCode,
    ).toBe(403);
    // Rotating again without a scope keeps the narrowed set.
    const again = (
      await token({
        grant_type: "refresh_token",
        refresh_token: narrowed.refresh_token,
      })
    ).json();
    expect(again.scope).toBe("contacts:read");
    expect(
      (
        await app.inject({
          url: "/api/mail/accounts",
          headers: bearer(again.access_token),
        })
      ).statusCode,
    ).toBe(403);
  });

  it("revokes the grant on /oauth/revoke, for an access or a refresh token", async () => {
    const { app, a, login, bearer, audit, clientIdOf } = await setup();
    const { res } = await login(a, "contacts:read");
    const t = res.json();
    const revoke = (value: string) =>
      app.inject({
        method: "POST",
        url: "/oauth/revoke",
        headers: FORM,
        payload: form({ token: value, client_id: clientIdOf.value }),
      });
    expect((await revoke(t.refresh_token)).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(t.access_token),
        })
      ).statusCode,
    ).toBe(401);
    // An unknown token is not an error (RFC 7009).
    expect((await revoke("oat_unknown")).statusCode).toBe(200);
    expect(audit().some((e) => e.cause === "revoked")).toBe(true);
  });

  it("refuses a revocation from another client", async () => {
    const { app, a, login, register, bearer } = await setup();
    const { res } = await login(a, "contacts:read");
    const other = await register();
    await app.inject({
      method: "POST",
      url: "/oauth/revoke",
      headers: FORM,
      payload: form({ token: res.json().access_token, client_id: other }),
    });
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(res.json().access_token),
        })
      ).statusCode,
    ).toBe(200);
  });

  it("refuses a wrong PKCE verifier and burns the code", async () => {
    const { a, register, pkce, consent, token, clientIdOf } = await setup();
    const clientId = await register();
    clientIdOf.value = clientId;
    const { challenge, verifier } = pkce();
    const callback = await consent(a, clientId, challenge, "contacts:read", [
      "contacts:read",
    ]);
    const code = callback.searchParams.get("code")!;
    const wrong = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: pkce().verifier,
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().error).toBe("invalid_grant");
    const right = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    expect(right.json().error).toBe("invalid_grant");
  });

  it("requires PKCE S256 on the authorization request", async () => {
    const { app, register } = await setup();
    const clientId = await register();
    const res = await app.inject({
      url: `/oauth/authorize?${form({ client_id: clientId, redirect_uri: REDIRECT, response_type: "code", state: "s" })}`,
    });
    expect(res.statusCode).toBe(302);
    const location = new URL(res.headers.location as string);
    expect(location.searchParams.get("error")).toBe("invalid_request");
    expect(location.searchParams.get("state")).toBe("s");
  });

  it("never redirects to a URI that is not registered exactly", async () => {
    const { app, a, register, pkce, authQuery } = await setup();
    const clientId = await register();
    const { challenge } = pkce();
    for (const redirect_uri of [
      "http://127.0.0.1:8765/callback/",
      "http://127.0.0.1:8765/other",
      "https://evil.example/cb",
    ]) {
      const query = authQuery(clientId, challenge, "contacts:read", {
        redirect_uri,
      });
      for (const url of ["/oauth/authorize", "/oauth/consent"]) {
        const res = await app.inject({
          url: `${url}?${query}`,
          headers: a.headers,
        });
        expect(res.statusCode, `${url} ${redirect_uri}`).toBe(400);
        expect(res.headers.location).toBeUndefined();
      }
    }
  });

  it("rejects a code exchanged with another redirect_uri or client", async () => {
    const { app, a, register, pkce, consent, token, clientIdOf } =
      await setup();
    const clientId = await register();
    clientIdOf.value = clientId;
    const { challenge, verifier } = pkce();
    const code = (
      await consent(a, clientId, challenge, "contacts:read", ["contacts:read"])
    ).searchParams.get("code")!;
    const mismatch = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: "http://127.0.0.1:8765/elsewhere",
      code_verifier: verifier,
    });
    expect(mismatch.json().error).toBe("invalid_grant");
    void app;
  });

  it("lets the user refuse", async () => {
    const { a, register, pkce, consent } = await setup();
    const clientId = await register();
    const { challenge } = pkce();
    const callback = await consent(
      a,
      clientId,
      challenge,
      "contacts:read",
      ["contacts:read"],
      "deny",
    );
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("state")).toBe("xyz");
    expect(callback.searchParams.get("code")).toBeNull();
  });

  it("refuses a consent that does not come from this site", async () => {
    const { app, a, register, pkce, authQuery } = await setup();
    const clientId = await register();
    const { challenge } = pkce();
    const res = await app.inject({
      method: "POST",
      url: "/oauth/consent",
      headers: { cookie: a.headers.cookie, ...FORM },
      payload:
        authQuery(clientId, challenge, "contacts:read") +
        "&decision=allow&grant=contacts:read",
    });
    expect(res.statusCode).toBe(403);
  });

  it("expires a code after 60 seconds and an access token after 15 minutes", async () => {
    const { app, db, a, register, pkce, consent, token, bearer, clientIdOf } =
      await setup();
    const clientId = await register();
    clientIdOf.value = clientId;
    const { challenge, verifier } = pkce();
    const code = (
      await consent(a, clientId, challenge, "contacts:read", ["contacts:read"])
    ).searchParams.get("code")!;
    const issued = db
      .prepare("select expires_at - ? as ttl from oauth_codes")
      .get(Date.now()) as { ttl: number };
    expect(issued.ttl).toBeGreaterThan(55_000);
    expect(issued.ttl).toBeLessThanOrEqual(60_000);
    db.prepare("update oauth_codes set expires_at = 1").run();
    const late = await token({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    });
    expect(late.json().error).toBe("invalid_grant");

    const { res } = await (async () => {
      const c2 = pkce();
      const cb = await consent(a, clientId, c2.challenge, "contacts:read", [
        "contacts:read",
      ]);
      return {
        res: await token({
          grant_type: "authorization_code",
          code: cb.searchParams.get("code")!,
          redirect_uri: REDIRECT,
          code_verifier: c2.verifier,
        }),
      };
    })();
    const ttl = db
      .prepare(
        "select (expires_at - created_at) as ttl, kind from oauth_tokens order by id",
      )
      .all() as { ttl: number; kind: string }[];
    expect(ttl.map((t) => [t.kind, t.ttl])).toEqual([
      ["access", 15 * 60_000],
      ["refresh", 30 * 24 * 3_600_000],
    ]);
    db.prepare(
      "update oauth_tokens set expires_at = 1 where kind = 'access'",
    ).run();
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(res.json().access_token),
        })
      ).statusCode,
    ).toBe(401);
  });

  it("stops a token when its user is disabled", async () => {
    const { app, db, a, login, bearer } = await setup();
    const { res } = await login(a, "contacts:read");
    db.prepare("update users set disabled_at = 1 where email = ?").run(a.email);
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(res.json().access_token),
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe("scopes", () => {
  it("answers 403 insufficient_scope when the grant lacks the scope", async () => {
    const { app, a, login, bearer } = await setup();
    const { res } = await login(a, "contacts:read");
    const access = bearer(res.json().access_token);
    const write = await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: access,
      payload: { name: "Nope" },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().message).toContain("insufficient_scope");
    expect(write.headers["www-authenticate"]).toMatch(
      /error="insufficient_scope", scope="companies:write", resource_metadata=/,
    );
    const mail = await app.inject({
      url: "/api/mail/accounts/acc-a/mailboxes",
      headers: access,
    });
    expect(mail.statusCode).toBe(403);
    expect(mail.headers["www-authenticate"]).toContain('scope="mail:read"');
  });

  it("needs the delete scope for any DELETE and for a merge", async () => {
    const { app, db, a, login, bearer } = await setup();
    db.prepare(
      "insert into companies (name, owner_id) values ('Gone', 1)",
    ).run();
    const without = await login(a, "companies:write contacts:write");
    const headers = bearer(without.res.json().access_token);
    const denied = await app.inject({
      method: "DELETE",
      url: "/api/companies/1",
      headers,
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.headers["www-authenticate"]).toContain('scope="delete"');
    const merge = await app.inject({
      method: "POST",
      url: "/api/contacts/merge",
      headers,
      payload: {},
    });
    expect(merge.statusCode).toBe(403);
    const withDelete = await login(a, "companies:write delete");
    const ok = await app.inject({
      method: "DELETE",
      url: "/api/companies/1",
      headers: bearer(withDelete.res.json().access_token),
    });
    // Scope accepted; the sensitive delete is then held for approval.
    expect(ok.statusCode).toBe(202);
  });

  it("lets a write scope read, and refuses entities no scope covers", async () => {
    const { app, a, login, bearer } = await setup();
    const { res } = await login(a, "companies:write");
    const headers = bearer(res.json().access_token);
    expect(
      (await app.inject({ url: "/api/companies", headers })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: "/api/contacts", headers })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ url: "/api/unknown_thing", headers })).statusCode,
    ).toBe(403);
  });

  it("keeps session-only routes out of an OAuth token's reach", async () => {
    const { app, a, login, bearer } = await setup();
    const { res } = await login(
      a,
      OAUTH_SCOPES.filter((s) => !s.startsWith("admin")).join(" "),
    );
    const headers = bearer(res.json().access_token);
    for (const [method, url] of [
      ["GET", "/auth/session"],
      ["GET", "/api/settings/sessions"],
      ["GET", "/api/events"],
      ["GET", "/api/push/prefs"],
    ] as const) {
      const r = await app.inject({ method, url, headers });
      expect(r.statusCode, url).toBe(403);
    }
  });

  it("maps every route that accepts an OAuth token to a scope", async () => {
    const { app } = await setup();
    const { POLICIES } = await import("../src/auth/policy.ts");
    const unmapped = app.routeTable
      .filter(({ method }) => method !== "HEAD" && method !== "OPTIONS")
      .filter(({ config }) => {
        const p = config?.policy;
        return p !== undefined && "oauth" in POLICIES[p] && POLICIES[p].oauth;
      })
      .filter(
        ({ method, url }) => scopeFor(method, url, "contacts") === undefined,
      )
      .map(({ method, url }) => `${method} ${url}`);
    expect(unmapped).toEqual([]);
  });

  it("derives scopes from method and route", () => {
    expect(scopeFor("GET", "/api/:entity", "contacts_summary")?.all).toEqual([
      "contacts:read",
    ]);
    expect(scopeFor("PATCH", "/api/:entity/:id", "deals")?.all).toEqual([
      "deals:write",
    ]);
    expect(scopeFor("DELETE", "/api/:entity/:id", "tags")?.all).toEqual([
      "tags:write",
      "delete",
    ]);
    expect(scopeFor("POST", "/api/contacts/merge", undefined)?.all).toEqual([
      "contacts:write",
      "delete",
    ]);
    expect(
      scopeFor("GET", "/api/mail/accounts/:accountId/messages", undefined)?.all,
    ).toEqual(["mail:read"]);
    expect(
      scopeFor("POST", "/api/mail/accounts/:accountId/send", undefined)?.all,
    ).toEqual(["mail:send"]);
    expect(
      scopeFor("GET", "/api/calendar/accounts/:accountId/events", undefined)
        ?.all,
    ).toEqual(["calendar:read"]);
    expect(
      scopeFor("DELETE", "/api/admin/domains/:id", undefined)?.all,
    ).toEqual(["admin:write", "delete"]);
    expect(scopeFor("GET", "/api/:entity", "nope")).toBeUndefined();
    expect(satisfies(["mail:send"], "mail:read")).toBe(true);
    expect(satisfies(["contacts:read"], "contacts:write")).toBe(false);
  });
});

describe("user binding", () => {
  it("acts as its user and cannot reach another user's mailbox", async () => {
    const { app, a, login, bearer } = await setup();
    const { res } = await login(a, "mail:read tasks:write");
    const headers = bearer(res.json().access_token);
    const own = await app.inject({
      url: "/api/mail/accounts/acc-a/mailboxes",
      headers,
    });
    expect(own.statusCode).toBe(200);
    const other = await app.inject({
      url: "/api/mail/accounts/acc-b/mailboxes",
      headers,
    });
    expect(other.statusCode).toBe(403);
    const accounts = await app.inject({ url: "/api/mail/accounts", headers });
    expect(
      accounts.json().map((x: { accountId: string }) => x.accountId),
    ).toEqual(["acc-a"]);
  });

  it("cannot impersonate another user as the owner of a task", async () => {
    const { app, db, a, login, bearer } = await setup();
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name) values ('c1', 'Ada')",
    ).run();
    const { res } = await login(a, "tasks:write");
    const headers = bearer(res.json().access_token);
    const b = db
      .prepare("select id from users where email = 'b@example.test'")
      .get() as { id: number };
    const spoof = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers,
      payload: { contact_id: 1, text: "x", owner_id: b.id },
    });
    expect(spoof.statusCode).toBe(403);
    const mine = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers,
      payload: { contact_id: 1, text: "mine" },
    });
    expect(mine.statusCode).toBe(201);
    const me = db
      .prepare("select id from users where email = 'a@example.test'")
      .get() as { id: number };
    expect(mine.json().owner_id).toBe(me.id);
  });

  it("records the OAuth client and user in the audit log of a write", async () => {
    const { app, db, a, login, bearer, clientIdOf } = await setup();
    const { res } = await login(a, "companies:write");
    await app.inject({
      method: "POST",
      url: "/api/companies",
      headers: bearer(res.json().access_token),
      payload: { name: "Audited" },
    });
    const row = db
      .prepare(
        "select actor from audit_log where entity = 'companies' order by id desc",
      )
      .get() as { actor: string };
    expect(row.actor).toBe(`oauth:${clientIdOf.value}:a@example.test`);
  });
});

describe("administration scopes", () => {
  it("does not offer admin scopes to a normal user, and ignores a forged tick", async () => {
    const {
      app,
      a,
      register,
      pkce,
      authQuery,
      consent,
      token,
      bearer,
      clientIdOf,
    } = await setup();
    const clientId = await register();
    clientIdOf.value = clientId;
    const { challenge, verifier } = pkce();
    const query = authQuery(clientId, challenge, "contacts:read admin:read");
    const page = await app.inject({
      url: `/oauth/consent?${query}`,
      headers: a.headers,
    });
    expect(page.body).not.toContain('value="admin:read"');
    expect(page.body).toContain('value="contacts:read"');
    const callback = await consent(
      a,
      clientId,
      challenge,
      "contacts:read admin:read",
      ["contacts:read", "admin:read"],
    );
    const t = (
      await token({
        grant_type: "authorization_code",
        code: callback.searchParams.get("code")!,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      })
    ).json();
    expect(t.scope).toBe("contacts:read");
    const admin = await app.inject({
      url: "/api/admin/accounts",
      headers: bearer(t.access_token),
    });
    expect(admin.statusCode).toBe(403);
  });

  it("refuses a consent page that would offer nothing", async () => {
    const { app, a, register, pkce, authQuery } = await setup();
    const clientId = await register();
    const res = await app.inject({
      url: `/oauth/consent?${authQuery(clientId, pkce().challenge, "admin:write")}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(403);
  });

  it("makes the super-admin a super-admin only with an admin scope", async () => {
    const { app, root, login, bearer } = await setup();
    const plain = await login(root, "contacts:read mail:read");
    const headers = bearer(plain.res.json().access_token);
    const accounts = await app.inject({ url: "/api/mail/accounts", headers });
    expect(
      accounts.json().map((x: { accountId: string }) => x.accountId),
    ).toEqual(["acc-root"]);
    expect(
      (await app.inject({ url: "/api/mail/accounts/acc-a/mailboxes", headers }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ url: "/api/admin/accounts", headers })).statusCode,
    ).toBe(403);

    const admin = await login(root, "mail:read admin:read");
    const adminHeaders = bearer(admin.res.json().access_token);
    const other = await app.inject({
      url: "/api/mail/accounts/acc-a/mailboxes",
      headers: adminHeaders,
    });
    // SAFE-1: an admin scope opens administration, never another user's mailbox.
    expect(other.statusCode).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/mail/accounts/acc-root/mailboxes",
          headers: adminHeaders,
        })
      ).statusCode,
    ).not.toBe(403);
    const policyPassed = await app.inject({
      url: "/api/admin/accounts",
      headers: adminHeaders,
    });
    expect(policyPassed.statusCode).not.toBe(403);
    expect(policyPassed.statusCode).not.toBe(401);
    // Reading administration does not allow writing it.
    const write = await app.inject({
      method: "POST",
      url: "/api/admin/accounts/adopt",
      headers: adminHeaders,
      payload: {},
    });
    expect(write.statusCode).toBe(403);
  });
});

describe("API key creation", () => {
  it("refuses an OAuth token with admin:write and still serves the browser session", async () => {
    const { app, db, root, login, bearer } = await setup();
    const admin = await login(root, "admin:write");
    const payload = { name: "stolen", scope: "write" };
    const viaOauth = await app.inject({
      method: "POST",
      url: "/api/admin/ai-access/keys",
      headers: bearer(admin.res.json().access_token),
      payload,
    });
    expect(viaOauth.statusCode).toBe(403);
    expect(db.prepare("select count(*) as n from api_tokens").get()).toEqual({
      n: 0,
    });
    const viaSession = await app.inject({
      method: "POST",
      url: "/api/admin/ai-access/keys",
      headers: root.headers,
      payload,
    });
    expect(viaSession.statusCode).toBe(201);
  });
});

describe("approval visibility", () => {
  it("shows a held action to the grant that made it, not to another grant of the same user", async () => {
    const { app, a, login, bearer } = await setup();
    const first = bearer(
      (await login(a, "companies:write delete")).res.json().access_token,
    );
    const second = bearer(
      (await login(a, "companies:write delete")).res.json().access_token,
    );
    const held = await app.inject({
      method: "DELETE",
      url: "/api/companies/1",
      headers: first,
    });
    expect(held.statusCode).toBe(202);
    const url = `/api/approvals/${held.json().pendingActionId}`;
    expect((await app.inject({ url, headers: first })).statusCode).toBe(200);
    expect((await app.inject({ url, headers: second })).statusCode).toBe(404);
    expect((await app.inject({ url, headers: a.headers })).statusCode).toBe(
      200,
    );
  });
});

describe("client registration abuse", () => {
  const fill = (db: Db, n: number, createdAt: number) => {
    const insert = db.prepare(
      "insert into oauth_clients (client_id, client_name, redirect_uris, created_at) values (?, 'x', '[\"https://x.example/cb\"]', ?)",
    );
    for (let i = 0; i < n; i++)
      insert.run(`filler-${createdAt}-${i}`, createdAt);
  };

  it("purges clients with no grant older than 24 h, keeps used and recent ones, before applying the cap", async () => {
    const { app, db, register } = await setup();
    const used = await register();
    db.prepare(
      "update oauth_clients set created_at = 1 where client_id = ?",
    ).run(used);
    db.prepare(
      "insert into oauth_grants (user_id, client_id, scopes, created_at) values (1, ?, 'contacts:read', 1)",
    ).run(used);
    fill(db, 1500, 1); // stale, never authorized
    fill(db, 499, Date.now()); // recent: kept
    const full = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: { redirect_uris: [REDIRECT] },
    });
    expect(full.statusCode).toBe(201); // 2000 reached, the stale ones went first
    const left = (
      db.prepare("select count(*) as n from oauth_clients").get() as {
        n: number;
      }
    ).n;
    expect(left).toBe(1 + 499 + 1);
    expect(
      db.prepare("select 1 from oauth_clients where client_id = ?").get(used),
    ).toBeDefined();
  });

  it("still refuses past the cap when every client is recent", async () => {
    const { app, db } = await setup();
    fill(db, 2000, Date.now());
    const res = await app.inject({
      method: "POST",
      url: "/oauth/register",
      payload: { redirect_uris: [REDIRECT] },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rate-limits /oauth/token", async () => {
    const { app } = await setup();
    const hit = () =>
      app.inject({
        method: "POST",
        url: "/oauth/token",
        headers: FORM,
        payload: form({ grant_type: "refresh_token", client_id: "nope" }),
      });
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await hit()).statusCode;
    expect(last).toBe(429);
  });

  it("shows the redirect host prominently on the consent page", async () => {
    const { app, a, register, pkce, authQuery } = await setup();
    const clientId = await register("https://evil.example.org/cb");
    const res = await app.inject({
      url: `/oauth/consent?${authQuery(clientId, pkce().challenge, "contacts:read", { redirect_uri: "https://evil.example.org/cb" })}`,
      headers: a.headers,
    });
    expect(res.body).toContain('class="dest"');
    expect(res.body).toContain("<strong>evil.example.org</strong>");
  });
});

describe("search and activity scopes", () => {
  const seedAcme = (db: Db) => {
    db.prepare(
      "insert into companies (id, name, created_at) values (1, 'Acmecorp', '2026-01-01T00:00:00Z')",
    ).run();
    db.prepare(
      "insert into contact_refs (id, stalwart_id, first_name, last_name, company_id, first_seen, email_jsonb) values (1, 's1', 'Acme', 'Person', 1, '2026-01-02T00:00:00Z', '[]')",
    ).run();
  };
  const kinds = (body: { resource: string }[]) => [
    ...new Set(body.map((x) => x.resource)),
  ];

  it("returns only the kinds of record the token's read scopes cover", async () => {
    const { app, db, a, login, bearer } = await setup();
    seedAcme(db);
    const narrow = bearer(
      (await login(a, "contacts:read")).res.json().access_token,
    );
    const wide = bearer(
      (await login(a, "contacts:read companies:read")).res.json().access_token,
    );
    const search = (headers: Record<string, string>) =>
      app.inject({ url: "/api/search?q=acme", headers });
    expect(kinds((await search(narrow)).json())).toEqual(["contacts"]);
    expect(kinds((await search(wide)).json()).sort()).toEqual([
      "companies",
      "contacts",
    ]);
    expect(kinds((await search(a.headers)).json()).sort()).toEqual([
      "companies",
      "contacts",
    ]);
    // Asking for a resource the scopes do not cover returns nothing for it.
    const asked = await app.inject({
      url: "/api/search?q=acme&resources=companies",
      headers: narrow,
    });
    expect(asked.json()).toEqual([]);
  });

  it("limits the activity feed the same way and blanks embedded records", async () => {
    const { app, db, a, login, bearer } = await setup();
    seedAcme(db);
    const feed = async (headers: Record<string, string>) =>
      (await app.inject({ url: "/api/activity", headers })).json() as {
        type: string;
        company: unknown;
        contact: unknown;
      }[];
    const narrow = await feed(
      bearer((await login(a, "contacts:read")).res.json().access_token),
    );
    expect(narrow.map((x) => x.type)).toEqual(["contact.created"]);
    expect(narrow.every((x) => x.company === null)).toBe(true);
    const session = await feed(a.headers);
    expect(session.map((x) => x.type).sort()).toEqual([
      "company.created",
      "contact.created",
    ]);
  });
});

describe("rate limit", () => {
  it("limits one client acting as one user, apart from the address limit", async () => {
    const { app, a, b, login, bearer } = await setup({
      oauthRequestsPerMinute: 3,
    });
    const first = await login(a, "contacts:read");
    const headers = bearer(first.res.json().access_token);
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push(
        (await app.inject({ url: "/api/contacts", headers })).statusCode,
      );
    }
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    // Another client and user is not slowed down by it.
    const second = await login(b, "contacts:read");
    expect(
      (
        await app.inject({
          url: "/api/contacts",
          headers: bearer(second.res.json().access_token),
        })
      ).statusCode,
    ).toBe(200);
  });
});

describe("legacy API keys", () => {
  it("still work on the records routes and are refused on OAuth-only routes", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("legacy", "write");
    const headers = { authorization: `Bearer ${token}` };
    expect(
      (await app.inject({ url: "/api/contacts", headers })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: "/api/mail/accounts", headers })).statusCode,
    ).toBe(401);
  });
});
