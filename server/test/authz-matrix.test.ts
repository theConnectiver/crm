import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { isMintedActor } from "../src/auth/actor.ts";
import { ALLOWLIST } from "../src/auth/allowlist.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";
import { startFakeMailServer } from "./fixtures/jmap-mail-server.ts";

// Authorization matrix. Each module parcel (ML1, CA1, CT1, AP1, AD1) extends
// it with its own routes. Today: the routes that exist.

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
    return { email, headers: { cookie } };
  };
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  const root = addUser("root", "super-admin");
  let seen: unknown;
  app.get(
    "/api/admin/probe",
    { config: { policy: "super-admin" } },
    async (request) => {
      seen = request.actor;
      return { role: request.actor?.role ?? null };
    },
  );
  await app.ready();
  return { app, a, b, root, actor: () => seen };
}

describe("authorization matrix", () => {
  it("answers 401 without credentials on every route that is not allowlisted", async () => {
    const { app } = await setup();
    const checked: string[] = [];
    for (const { method, url, config } of app.routeTable) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      if (ALLOWLIST.has(`${method} ${url}`) || config?.public) continue;
      const res = await app.inject({
        method: method as "GET",
        url: url.replace(/:\w+/g, "1"),
      });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
      checked.push(`${method} ${url}`);
    }
    expect(checked).toContain("GET /openapi.json");
    expect(checked).toContain("POST /auth/logout");
    expect(checked).toContain("GET /auth/session");
    expect(checked).toContain("GET /auth/tokens");
  });

  it("serves the allowlisted routes without credentials", async () => {
    const { app } = await setup();
    expect((await app.inject({ url: "/healthz" })).statusCode).toBe(200);
  });

  it("keeps user A and user B apart: each session sees only itself", async () => {
    const { app, a, b } = await setup();
    const as = (who: { headers: { cookie: string } }) =>
      app.inject({ url: "/auth/session", headers: who.headers });
    expect((await as(a)).json()).toEqual({ email: a.email });
    expect((await as(b)).json()).toEqual({ email: b.email });
    // A signs out: B's session is untouched.
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: {
        ...a.headers,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    });
    expect(out.statusCode).toBe(204);
    expect((await as(a)).statusCode).toBe(401);
    expect((await as(b)).statusCode).toBe(200);
  });

  it("refuses a user on an administration route (403) and lets the super-admin in (200)", async () => {
    const { app, a, root, actor } = await setup();
    const call = (headers: Record<string, string>) =>
      app.inject({ url: "/api/admin/probe", headers });
    expect((await call(a.headers)).statusCode).toBe(403);
    expect(actor()).toBeUndefined();
    const ok = await call(root.headers);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ role: "super-admin" });
    expect(isMintedActor(actor())).toBe(true);
  });

  it("refuses an API token on a session-only or administration route", async () => {
    const { app } = await setup();
    const { token } = app.tokens.create("t", "write");
    const headers = { authorization: `Bearer ${token}` };
    for (const url of ["/auth/session", "/auth/tokens", "/api/admin/probe"]) {
      expect((await app.inject({ url, headers })).statusCode, url).toBe(401);
    }
    expect(
      (await app.inject({ url: "/openapi.json", headers })).statusCode,
    ).toBe(200);
  });

  it("shows records to every user by default; the owner filter only narrows (ownership is a field, not a right)", async () => {
    const { app, a, b, root } = await setup();
    const id = (email: string) =>
      (
        current!.db
          .prepare("select id from users where email = ?")
          .get(email) as {
          id: number;
        }
      ).id;
    current!.db
      .prepare(
        "insert into companies (name, owner_id) values ('A co', ?), ('B co', ?)",
      )
      .run(id(a.email), id(b.email));
    for (const who of [a, b, root]) {
      const res = await app.inject({
        url: "/api/companies",
        headers: who.headers,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveLength(2);
    }
    const filtered = await app.inject({
      url: `/api/companies?owner_id=${id(a.email)}`,
      headers: b.headers,
    });
    expect(filtered.json()).toMatchObject([{ name: "A co" }]);
  });

  it("answers 401 without a session on organizations and users", async () => {
    const { app } = await setup();
    for (const url of ["/api/organizations", "/api/users"]) {
      expect((await app.inject({ url })).statusCode, url).toBe(401);
    }
  });

  it("refuses every write on users (405), whoever asks", async () => {
    const { app, a, root } = await setup();
    const origin = {
      origin: "http://localhost:80",
      "sec-fetch-site": "same-origin",
    };
    for (const who of [a, root]) {
      const headers = { ...who.headers, ...origin };
      for (const [method, url] of [
        ["POST", "/api/users"],
        ["PATCH", "/api/users/1"],
        ["DELETE", "/api/users/1"],
      ] as const) {
        const res = await app.inject({
          method,
          url,
          headers,
          payload:
            method === "DELETE" ? undefined : { email: "x@example.test" },
        });
        expect(res.statusCode, `${method} ${url}`).toBe(405);
      }
    }
  });

  it("lets a plain user read organizations and users", async () => {
    const { app, a } = await setup();
    for (const url of ["/api/organizations", "/api/users"]) {
      expect(
        (await app.inject({ url, headers: a.headers })).statusCode,
        url,
      ).toBe(200);
    }
  });
});

describe("authorization matrix: mail routes (ML1)", () => {
  async function mailSetup() {
    const server = await startFakeMailServer();
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db };
    const user = (n: string, role: "user" | "super-admin") => {
      const email = `${n}@example.test`;
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
      ).run(`acc-${n}`, email, role);
      const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
      return { headers: { cookie } };
    };
    const who = {
      a: user("a", "user"),
      b: user("b", "user"),
      root: user("root", "super-admin"),
    };
    await app.ready();
    return { app, server, ...who };
  }
  const status = (
    app: FastifyInstance,
    url: string,
    headers?: Record<string, string>,
  ) => app.inject({ url, headers }).then((r) => r.statusCode);

  it("answers 401 without a session on every mail route", async () => {
    const { app, server } = await mailSetup();
    for (const url of ["/api/mail/accounts", "/api/mail/mailboxes"]) {
      expect(await status(app, url), url).toBe(401);
    }
    await server.close();
  });

  it("answers 403 to user A on B's mailbox and 200 to the super-admin", async () => {
    const { app, server, a, b, root } = await mailSetup();
    const url = "/api/mail/mailboxes?account=acc-b";
    expect(await status(app, url, a.headers)).toBe(403);
    expect(await status(app, url, b.headers)).toBe(200);
    expect(await status(app, url, root.headers)).toBe(200);
    expect(await status(app, "/api/mail/accounts", a.headers)).toBe(200);
    await server.close();
  });
});
