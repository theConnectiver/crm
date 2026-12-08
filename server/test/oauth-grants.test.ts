import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(undefined, {
    requestsPerMinute: 10_000,
    authFailuresPerMinute: 10_000,
  });
  current = { app, db };
  const user = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
        )
        .run(`acc-${n}`, email, role).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const a = user("a", "user");
  const b = user("b", "user");
  const root = user("root", "super-admin");
  db.prepare(
    "insert into oauth_clients (client_id, client_name, redirect_uris, created_at) values ('c1', 'Assistant', '[]', 0)",
  ).run();
  const grantFor = (userId: number) =>
    Number(
      db
        .prepare(
          "insert into oauth_grants (user_id, client_id, scopes, created_at) values (?, 'c1', 'contacts:read delete', 1000)",
        )
        .run(userId).lastInsertRowid,
    );
  await app.ready();
  return { app, db, a, b, root, grantFor };
}

describe("OAuth grants", () => {
  it("lists own grants for a user and all of them for the super-admin", async () => {
    const e = await setup();
    const ga = e.grantFor(e.a.id);
    e.grantFor(e.b.id);
    const mine = await e.app.inject({
      method: "GET",
      url: "/api/oauth/grants",
      headers: e.a.headers,
    });
    expect(mine.json().map((g: { id: number }) => g.id)).toEqual([ga]);
    expect(mine.json()[0]).toMatchObject({
      clientName: "Assistant",
      userEmail: "a@example.test",
      scopes: ["contacts:read", "delete"],
    });
    const all = await e.app.inject({
      method: "GET",
      url: "/api/oauth/grants",
      headers: e.root.headers,
    });
    expect(all.json()).toHaveLength(2);
  });

  it("revokes a grant, audits it, and hides other users' grants as not found", async () => {
    const e = await setup();
    const gb = e.grantFor(e.b.id);
    const foreign = await e.app.inject({
      method: "DELETE",
      url: `/api/oauth/grants/${gb}`,
      headers: e.a.headers,
    });
    expect(foreign.statusCode).toBe(404);
    const own = await e.app.inject({
      method: "DELETE",
      url: `/api/oauth/grants/${gb}`,
      headers: e.b.headers,
    });
    expect(own.statusCode).toBe(204);
    const list = await e.app.inject({
      method: "GET",
      url: "/api/oauth/grants",
      headers: e.b.headers,
    });
    expect(list.json()).toEqual([]);
    expect(
      e.db
        .prepare(
          "select actor, cause from audit_log where entity = 'oauth_grants' and record_id = ?",
        )
        .get(gb),
    ).toEqual({ actor: "session:b@example.test", cause: "revoked" });
  });
});
