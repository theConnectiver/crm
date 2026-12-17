import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// SEC-4: a record cannot point at a parent the caller cannot see.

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
  const insert = (sql: string, ...args: unknown[]) =>
    Number(db.prepare(sql).run(...args).lastInsertRowid);
  const mine = {
    company: insert(
      "insert into companies (name, owner_id) values ('A', ?)",
      a.id,
    ),
    contact: insert(
      "insert into contact_refs (stalwart_id, owner_id) values ('c-a', ?)",
      a.id,
    ),
    deal: insert(
      "insert into deals (name, stage, owner_id) values ('D', 'new', ?)",
      a.id,
    ),
  };
  const theirs = {
    company: insert(
      "insert into companies (name, owner_id) values ('B', ?)",
      b.id,
    ),
    contact: insert(
      "insert into contact_refs (stalwart_id, owner_id) values ('c-b', ?)",
      b.id,
    ),
    deal: insert(
      "insert into deals (name, stage, owner_id) values ('D', 'new', ?)",
      b.id,
    ),
  };
  const count = (table: string) =>
    (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
  const post = async (
    who: { headers: Record<string, string> },
    path: string,
    payload: object,
  ) =>
    await app.inject({
      method: "POST",
      url: path,
      headers: who.headers,
      payload,
    });
  const patch = async (
    who: { headers: Record<string, string> },
    path: string,
    payload: object,
  ) =>
    await app.inject({
      method: "PATCH",
      url: path,
      headers: who.headers,
      payload,
    });
  return { db, root, a, mine, theirs, count, post, patch };
}

describe("foreign keys stay inside the caller's scope", () => {
  it("creates a note on an own contact", async () => {
    const { a, mine, post, count } = await setup();
    const res = await post(a, "/api/contact_notes", {
      contact_id: mine.contact,
      text: "x",
    });
    expect(res.statusCode).toBe(201);
    expect(count("contact_notes")).toBe(1);
  });

  it.each([
    ["contact_notes", "contact", "contact_id", { text: "x" }],
    ["tasks", "contact", "contact_id", { text: "x" }],
    ["deal_notes", "deal", "deal_id", { text: "x" }],
    ["deals", "company", "company_id", { name: "n", stage: "new" }],
  ] as const)(
    "refuses a %s create pointing at a foreign parent with 404 and writes nothing",
    async (table, parent, column, extra) => {
      const { a, theirs, post, count } = await setup();
      const before = count(table);
      const res = await post(a, `/api/${table}`, {
        ...extra,
        [column]: theirs[parent],
      });
      expect(res.statusCode).toBe(404);
      expect(count(table)).toBe(before);
    },
  );

  it("refuses a deal whose contact_ids holds one foreign contact", async () => {
    const { a, mine, theirs, post, count } = await setup();
    const res = await post(a, "/api/deals", {
      name: "n",
      stage: "new",
      contact_ids: [mine.contact, theirs.contact],
    });
    expect(res.statusCode).toBe(404);
    expect(count("deals")).toBe(2);
  });

  it("refuses to re-point a contact at a foreign company, but allows an unrelated edit", async () => {
    const { db, a, mine, theirs, patch } = await setup();
    const res = await patch(a, `/api/contacts/${mine.contact}`, {
      company_id: theirs.company,
    });
    expect(res.statusCode).toBe(404);
    db.prepare("update contact_refs set company_id = ? where id = ?").run(
      theirs.company,
      mine.contact,
    );
    const ok = await patch(a, `/api/contacts/${mine.contact}`, {
      company_id: theirs.company,
    });
    expect(ok.statusCode).not.toBe(404);
  });

  it("refuses to move a task to a foreign contact", async () => {
    const { db, a, mine, theirs, patch } = await setup();
    const task = Number(
      db
        .prepare(
          "insert into tasks (contact_id, text, owner_id) values (?, 't', ?)",
        )
        .run(mine.contact, a.id).lastInsertRowid,
    );
    const res = await patch(a, `/api/tasks/${task}`, {
      contact_id: theirs.contact,
    });
    expect(res.statusCode).toBe(404);
    expect(
      (
        db.prepare("select contact_id from tasks where id = ?").get(task) as {
          contact_id: number;
        }
      ).contact_id,
    ).toBe(mine.contact);
  });

  it("lets a super-admin attach to any parent", async () => {
    const { root, theirs, post } = await setup();
    const res = await post(root, "/api/contact_notes", {
      contact_id: theirs.contact,
      text: "x",
    });
    expect(res.statusCode).toBe(201);
  });
});

describe("parent links follow the parent's READ scope", () => {
  const roleWith = (db: Db, userId: number, permissions: object): void => {
    const id = Number(
      db
        .prepare(
          "insert into roles (name, permissions, created_at) values ('mixed', ?, 0)",
        )
        .run(JSON.stringify(permissions)).lastInsertRowid,
    );
    db.prepare("update users set role_id = ? where id = ?").run(id, userId);
  };

  it("links a note to a contact the caller can read but not write", async () => {
    const { db, a, theirs, post } = await setup();
    roleWith(db, a.id, {
      "*": { read: "own", write: "own", delete: "own" },
      contacts: { read: "all", write: "own" },
    });
    const res = await post(a, "/api/contact_notes", {
      contact_id: theirs.contact,
      text: "x",
    });
    expect(res.statusCode).toBe(201);
  });

  it("answers 404 when the caller cannot read the parent, even if it can write it", async () => {
    const { db, a, theirs, post, count } = await setup();
    roleWith(db, a.id, {
      "*": { read: "own", write: "own", delete: "own" },
      contacts: { write: "all" },
    });
    const res = await post(a, "/api/contact_notes", {
      contact_id: theirs.contact,
      text: "x",
    });
    expect(res.statusCode).toBe(404);
    expect(count("contact_notes")).toBe(0);
  });
});
