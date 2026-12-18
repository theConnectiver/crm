import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// OWN-1: the users list (owner picker) follows the caller's read scope, so a
// member limited to own or team rows never learns other users' emails.

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup(scope: "own" | "team" | "all") {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db };
  db.prepare(
    "insert into teams (id, name, created_at) values (1, 't', 0)",
  ).run();
  const addUser = (
    n: string,
    role: "user" | "super-admin",
    team: number | null,
  ) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, team_id, created_at) values (?, ?, ?, ?, 0)",
    ).run(`acc-${n}`, email, role, team);
    const id = (
      db.prepare("select id from users where email = ?").get(email) as {
        id: number;
      }
    ).id;
    return {
      id,
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const root = addUser("root", "super-admin", null);
  const a = addUser("a", "user", 1);
  const mate = addUser("mate", "user", 1);
  const other = addUser("other", "user", null);
  await app.ready();
  const roleId = Number(
    db
      .prepare(
        "insert into roles (name, permissions, created_at) values ('r', ?, 0)",
      )
      .run(
        JSON.stringify({ "*": { read: scope, write: scope, delete: scope } }),
      ).lastInsertRowid,
  );
  db.prepare("update users set role_id = ? where id = ?").run(roleId, a.id);
  return { app, root, a, mate, other };
}

const listIds = async (app: FastifyInstance, headers: object) =>
  (
    (
      await app.inject({ url: "/api/users", headers: headers as never })
    ).json() as { id: number }[]
  )
    .map((row) => row.id)
    .sort();

describe("users scoped by the caller's read scope", () => {
  it("lists only the caller's own row for scope own", async () => {
    const { app, a } = await setup("own");
    expect(await listIds(app, a.headers)).toEqual([a.id]);
  });

  it("answers 404 for another user's row for scope own, 200 for its own", async () => {
    const { app, a, other } = await setup("own");
    const get = (id: number) =>
      app.inject({ url: `/api/users/${id}`, headers: a.headers });
    expect((await get(other.id)).statusCode).toBe(404);
    expect((await get(a.id)).statusCode).toBe(200);
  });

  it("lists the caller and its team mates for scope team", async () => {
    const { app, a, mate } = await setup("team");
    expect(await listIds(app, a.headers)).toEqual([a.id, mate.id].sort());
  });

  it("lists every user for scope all and for a super-admin", async () => {
    const { app, a, root, mate, other } = await setup("all");
    const everyone = [root.id, a.id, mate.id, other.id].sort();
    expect(await listIds(app, a.headers)).toEqual(everyone);
    expect(await listIds(app, root.headers)).toEqual(everyone);
  });
});
