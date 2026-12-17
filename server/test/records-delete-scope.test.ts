import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// SEC-5: a delete never removes or detaches rows the caller cannot write.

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
    const id = (
      db.prepare("select id from users where email = ?").get(email) as {
        id: number;
      }
    ).id;
    return {
      id,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const root = addUser("root", "super-admin");
  const a = addUser("a", "user");
  const b = addUser("b", "user");
  await app.ready();
  const roleId = Number(
    db
      .prepare(
        "insert into roles (name, permissions, created_at) values ('own', ?, 0)",
      )
      .run(
        JSON.stringify({ "*": { read: "own", write: "own", delete: "own" } }),
      ).lastInsertRowid,
  );
  db.prepare("update users set role_id = ? where id in (?, ?)").run(
    roleId,
    a.id,
    b.id,
  );
  const company = (owner: number) =>
    Number(
      db
        .prepare("insert into companies (name, owner_id) values ('Acme', ?)")
        .run(owner).lastInsertRowid,
    );
  const deal = (companyId: number, owner: number) =>
    Number(
      db
        .prepare(
          "insert into deals (name, stage, company_id, owner_id) values ('D', 'new', ?, ?)",
        )
        .run(companyId, owner).lastInsertRowid,
    );
  const count = (table: string) =>
    (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
  return { app, root, a, b, company, deal, count };
}

describe("DELETE cascade scope", () => {
  it("cascades children the caller owns", async () => {
    const { app, a, company, deal, count } = await setup();
    const c = company(a.id);
    deal(c, a.id);

    const res = await app.inject({
      method: "DELETE",
      url: `/api/companies/${c}`,
      headers: a.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(count("companies")).toBe(0);
    expect(count("deals")).toBe(0);
  });

  it("refuses with 409 and deletes nothing when a child belongs to another user", async () => {
    const { app, a, b, company, deal, count } = await setup();
    const c = company(a.id);
    deal(c, a.id);
    deal(c, b.id);

    const res = await app.inject({
      method: "DELETE",
      url: `/api/companies/${c}`,
      headers: a.headers,
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({
      code: "DELETE_BLOCKED_FOREIGN_CHILDREN",
      count: 1,
    });
    expect(count("companies")).toBe(1);
    expect(count("deals")).toBe(2);
  });

  it("lets a super-admin delete the whole cascade", async () => {
    const { app, root, a, b, company, deal, count } = await setup();
    const c = company(a.id);
    deal(c, b.id);

    const res = await app.inject({
      method: "DELETE",
      url: `/api/companies/${c}`,
      headers: root.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(count("deals")).toBe(0);
  });
});
