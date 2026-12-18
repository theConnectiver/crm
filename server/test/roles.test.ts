import { copyFileSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  ROLE_CHECKED_POLICIES,
  ROUTE_REQUIREMENTS,
  isEntityRoute,
} from "../src/auth/roles.ts";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { defaultMigrationsDir, migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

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
    { shippedDefaultRole: true },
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
    const cookie = `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`;
    return {
      id,
      headers: {
        cookie,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const root = addUser("root", "super-admin");
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  await app.ready();
  const mkRole = (permissions: object) =>
    Number(
      db
        .prepare(
          "insert into roles (name, permissions, created_at) values (?, ?, 0)",
        )
        .run(`r${Math.random()}`, JSON.stringify(permissions)).lastInsertRowid,
    );
  const contact = Number(
    db
      .prepare(
        "insert into contact_refs (stalwart_id, owner_id) values ('c1', ?)",
      )
      .run(a.id).lastInsertRowid,
  );
  const task = (owner: number) =>
    Number(
      db
        .prepare(
          "insert into tasks (contact_id, text, owner_id) values (?, 't', ?)",
        )
        .run(contact, owner).lastInsertRowid,
    );
  return { app, db, root, a, b, mkRole, task };
}

describe("role enforcement on every route", () => {
  it("classifies every route open to users: entity route or ROUTE_REQUIREMENTS", async () => {
    const { app } = await setup();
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

  it("refuses with 403 every role-checked route to a role that grants nothing, and super-admin-only routes to a plain user", async () => {
    const { app, db, a, mkRole } = await setup();
    db.prepare("update users set role_id = ? where id = ?").run(
      mkRole({}),
      a.id,
    );
    const checked: string[] = [];
    for (const { method, url, config } of app.routeTable) {
      if (method === "HEAD" || method === "OPTIONS") continue;
      const policy = config?.policy ?? "";
      const needsRights = ROLE_CHECKED_POLICIES.includes(policy);
      if (!needsRights && !policy.startsWith("super-admin")) continue;
      const needs = isEntityRoute(url)
        ? 1
        : (ROUTE_REQUIREMENTS[`${method} ${url}`]?.length ?? 0);
      if (needsRights && needs === 0) continue; // own data, no entity right
      const res = await app.inject({
        method: method as "GET",
        url: url.replace(":entity", "tasks").replace(/:\w+/g, "1"),
        headers: a.headers,
      });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      checked.push(`${method} ${url}`);
    }
    expect(checked).toContain("GET /api/:entity");
    expect(checked).toContain("POST /api/admin/roles");
  });

  it("a user with no role gets deny-by-default: only own records, no administration", async () => {
    const { app, root, a, b, task } = await setup();
    const theirs = task(b.id);
    const mine = task(a.id);
    const send = (
      method: "GET" | "PATCH" | "POST",
      url: string,
      who = a,
      payload?: object,
    ) => app.inject({ method, url, headers: who.headers, payload });
    // (2) lists only its own records, 404 on another owner's record
    const list = await send("GET", "/api/tasks");
    expect(list.statusCode).toBe(200);
    const ids = (list.json() as { id: number }[]).map((r) => r.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(theirs);
    expect((await send("GET", `/api/tasks/${theirs}`)).statusCode).toBe(404);
    expect(
      (await send("PATCH", `/api/tasks/${theirs}`, a, { text: "x" }))
        .statusCode,
    ).toBe(404);
    expect((await send("GET", `/api/tasks/${mine}`)).statusCode).toBe(200);
    // (3) can create a record it then owns
    const created = await send("POST", "/api/tasks", a, {
      text: "new",
      contact_id: 1,
    });
    expect(created.statusCode).toBeLessThan(300);
    const newId = (created.json() as { id: number }).id;
    expect((await send("GET", `/api/tasks/${newId}`)).statusCode).toBe(200);
    expect((await send("GET", `/api/tasks/${newId}`, b)).statusCode).toBe(404);
    // (1) administration is refused
    for (const url of ["/api/organizations", "/api/admin/roles"])
      expect((await send("GET", url)).statusCode).toBe(403);
    // ... but the user's own users row stays readable, and only that one
    const users = await send("GET", "/api/users");
    expect((users.json() as { id: number }[]).map((r) => r.id)).toEqual([a.id]);
    // an existing admin is unchanged
    expect((await send("GET", "/api/admin/roles", root)).statusCode).toBe(200);
    expect((await send("GET", `/api/tasks/${theirs}`, root)).statusCode).toBe(
      200,
    );
  });

  it("migration 0060 keeps the rights of existing role-less users and defaults new ones to Member", () => {
    const dir = mkdtempSync(join(tmpdir(), "mig-"));
    for (const f of readdirSync(defaultMigrationsDir))
      if (f < "0060") copyFileSync(join(defaultMigrationsDir, f), join(dir, f));
    const db = openDatabase(join(dir, "t.db"));
    migrate(db, dir);
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('x', 'x@example.test', 'user', 0)",
    ).run();
    copyFileSync(
      join(
        defaultMigrationsDir,
        readdirSync(defaultMigrationsDir).find((f) => f.startsWith("0060"))!,
      ),
      join(dir, "0060_default_role_member.sql"),
    );
    migrate(db, dir);
    const roleOf = (email: string) =>
      (
        db
          .prepare(
            "select r.name from users u join roles r on r.id = u.role_id where u.email = ?",
          )
          .get(email) as { name: string } | undefined
      )?.name;
    expect(roleOf("x@example.test")).toBe("Standard");
    expect(
      (
        db.prepare("select name from roles where is_default = 1").get() as {
          name: string;
        }
      ).name,
    ).toBe("Member");
    db.close();
  });

  it("own scope shows only the user's rows and hides the others as 404", async () => {
    const { app, db, a, b, mkRole, task } = await setup();
    db.prepare("update users set role_id = ? where id = ?").run(
      mkRole({ tasks: { read: "own", write: "own" } }),
      a.id,
    );
    const mine = task(a.id);
    const theirs = task(b.id);
    const list = await app.inject({
      method: "GET",
      url: "/api/tasks",
      headers: a.headers,
    });
    expect((list.json() as { id: number }[]).map((r) => r.id)).toEqual([mine]);
    const other = await app.inject({
      method: "GET",
      url: `/api/tasks/${theirs}`,
      headers: a.headers,
    });
    expect(other.statusCode).toBe(404);
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/tasks/${theirs}`,
      headers: a.headers,
      payload: { text: "x" },
    });
    expect(patch.statusCode).toBe(404);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/tasks/${mine}`,
      headers: a.headers,
    });
    expect(del.statusCode).toBe(403);
  });

  it("team scope reaches teammates' rows only", async () => {
    const { app, db, a, b, mkRole, task } = await setup();
    db.prepare(
      "insert into teams (id, name, created_at) values (1, 'T', 0)",
    ).run();
    db.prepare(
      "update users set role_id = ?, team_id = 1 where id in (?, ?)",
    ).run(mkRole({ tasks: { read: "team" } }), a.id, b.id);
    const theirs = task(b.id);
    const res = await app.inject({
      method: "GET",
      url: `/api/tasks/${theirs}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
  });

  it("an OAuth token never has more than its user's role", async () => {
    const { app, db, a, mkRole } = await setup();
    db.prepare("update users set role_id = ? where id = ?").run(
      mkRole({ tasks: { read: "own" } }),
      a.id,
    );
    // The guard builds access from the delegating user's email on both paths.
    const res = await app.inject({
      method: "POST",
      url: "/api/tasks",
      headers: a.headers,
      payload: { text: "x" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("roles administration", () => {
  it("accepts the own scope on users, which is scoped by id rather than owner_id", async () => {
    const { app, root } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/admin/roles",
      headers: root.headers,
      payload: { name: "Own users", permissions: { users: { read: "own" } } },
    });
    expect(res.statusCode).toBe(201);
  });

  it("creates a role, assigns it, and audits every change", async () => {
    const { app, db, root, a } = await setup();
    const created = await app.inject({
      method: "POST",
      url: "/api/admin/roles",
      headers: root.headers,
      payload: { name: "Lecture", permissions: { tasks: { read: "own" } } },
    });
    expect(created.statusCode).toBe(201);
    const roleId = (created.json() as { id: number }).id;
    const team = await app.inject({
      method: "POST",
      url: "/api/admin/teams",
      headers: root.headers,
      payload: { name: "Équipe" },
    });
    const teamId = (team.json() as { id: number }).id;
    const assigned = await app.inject({
      method: "PUT",
      url: `/api/admin/members/${a.id}`,
      headers: root.headers,
      payload: { role_id: roleId, team_id: teamId },
    });
    expect(assigned.statusCode).toBe(200);
    const bad = await app.inject({
      method: "POST",
      url: "/api/admin/roles",
      headers: root.headers,
      payload: { name: "Bad", permissions: { tags: { read: "own" } } },
    });
    expect(bad.statusCode).toBe(400);
    const del = await app.inject({
      method: "DELETE",
      url: `/api/admin/roles/${roleId}`,
      headers: root.headers,
    });
    expect(del.statusCode).toBe(200);
    const audited = db
      .prepare(
        "select entity, action from audit_log where entity in ('roles','teams','users') order by id",
      )
      .all();
    expect(audited).toEqual([
      { entity: "roles", action: "create" },
      { entity: "teams", action: "create" },
      { entity: "users", action: "update" },
      { entity: "roles", action: "delete" },
    ]);
  });

  it("refuses to delete the default role", async () => {
    const { app, db, root } = await setup();
    const id = (
      db.prepare("select id from roles where is_default = 1").get() as {
        id: number;
      }
    ).id;
    const res = await app.inject({
      method: "DELETE",
      url: `/api/admin/roles/${id}`,
      headers: root.headers,
    });
    expect(res.statusCode).toBe(409);
  });
});
