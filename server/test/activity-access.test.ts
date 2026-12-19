import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// /api/activity follows the caller's read rights per entity.

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  ({ app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  ));
  const run = (sql: string) => db.exec(sql);
  run(
    "insert into companies (id, name, created_at) values (1, 'Acme', '2026-01-01T00:00:00Z')",
  );
  run(
    "insert into contact_refs (id, stalwart_id, first_name, last_name, company_id, first_seen, email_jsonb) values (1, 's1', 'john', 'doe', 1, '2026-02-01T00:00:00Z', '[]')",
  );
  run(
    "insert into deals (id, name, company_id, stage) values (1, 'Big', 1, 'won')",
  );
  run(
    "insert into contact_notes (contact_id, text, date) values (1, 'n', '2026-04-01T00:00:00Z')",
  );
  run(
    "insert into deal_notes (deal_id, text, date) values (1, 'dn', '2026-04-02T00:00:00Z')",
  );
  await app.ready();
});
afterEach(async () => {
  await app.close();
  db.close();
});

function user(
  name: string,
  role: "user" | "super-admin",
  permissions?: object,
) {
  const email = `${name}@example.test`;
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
  ).run(`acc-${name}`, email, role);
  if (permissions) {
    const id = Number(
      db
        .prepare(
          "insert into roles (name, permissions, created_at) values (?, ?, 0)",
        )
        .run(name, JSON.stringify(permissions)).lastInsertRowid,
    );
    db.prepare("update users set role_id = ? where email = ?").run(id, email);
  }
  return {
    cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${name}`, email })}`,
  };
}

type Row = Record<string, unknown> & { type: string };
const activity = async (headers: object) => {
  const res = await app.inject({
    url: "/api/activity?limit=200",
    headers: headers as never,
  });
  expect(res.statusCode).toBe(200);
  return res.json() as Row[];
};
const types = (rows: Row[]) => [...new Set(rows.map((r) => r.type))].sort();
const ALL_TYPES = [
  "company.created",
  "contact.created",
  "contactNote.created",
  "deal.created",
  "dealNote.created",
];

const status = async (headers: object) =>
  (
    await app.inject({
      url: "/api/activity?limit=200",
      headers: headers as never,
    })
  ).statusCode;

describe("activity feed access", () => {
  it("refuses a role with no read grant", async () => {
    expect(await status(user("none", "user", {}))).toBe(403);
  });

  it("refuses a role that cannot read deals or notes, so no such row leaks", async () => {
    const partial = user("partial", "user", {
      companies: { read: "all" },
      contacts: { read: "all" },
      deals: { read: "all" },
      contact_notes: { read: "all" },
    });
    expect(await status(partial)).toBe(403);
  });

  it("refuses a role that reads an entity only in its own scope", async () => {
    const own = user("own", "user", { "*": { read: "own" } });
    expect(await status(own)).toBe(403);
  });

  it("returns every row to a Standard role and to a super-admin", async () => {
    const standard = db
      .prepare("select permissions from roles where name = 'Standard'")
      .get() as { permissions: string };
    const std = await activity(
      user("std", "user", JSON.parse(standard.permissions)),
    );
    expect(types(std)).toEqual(ALL_TYPES);
    expect(types(await activity(user("root", "super-admin")))).toEqual(
      ALL_TYPES,
    );
  });
});
