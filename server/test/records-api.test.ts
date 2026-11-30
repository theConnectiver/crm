import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import { ENTITIES } from "../src/records/entities.ts";
import { makeApp } from "./helpers.ts";

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  ({ app, db } = await makeApp());
});
afterEach(async () => {
  await app.close();
  db.close();
});

const post = (url: string, payload: unknown) =>
  app.inject({ method: "POST", url, payload: payload as object });
const audit = () =>
  db
    .prepare(
      "select action, entity, record_id, cause, before_json, after_json from audit_log order by id",
    )
    .all() as {
    action: string;
    entity: string;
    record_id: number;
    cause: string | null;
    before_json: string | null;
    after_json: string | null;
  }[];

function seedCompanies() {
  const insert = db.prepare(
    "insert into companies (name, size, sector) values (?, ?, ?)",
  );
  insert.run("Acme", 10, "tech");
  insert.run("acorn", 50, null);
  insert.run("Zeta", 100, "tech");
  insert.run("Beta", null, "retail");
}

describe("list: filters, sort, pagination (HTTP)", () => {
  beforeEach(seedCompanies);
  const names = async (url: string) => {
    const res = await app.inject({ method: "GET", url });
    expect(res.statusCode).toBe(200);
    return (res.json() as { name: string }[]).map((r) => r.name);
  };

  const cases: [string, string, string[]][] = [
    ["eq", "/api/companies?name=Zeta", ["Zeta"]],
    ["neq", "/api/companies?size@neq=10", ["acorn", "Zeta"]],
    ["gt", "/api/companies?size@gt=10", ["acorn", "Zeta"]],
    ["gte", "/api/companies?size@gte=50", ["acorn", "Zeta"]],
    ["lt", "/api/companies?size@lt=50", ["Acme"]],
    ["lte", "/api/companies?size@lte=50", ["Acme", "acorn"]],
    ["like", "/api/companies?name@like=Ac%25", ["Acme", "acorn"]],
    ["ilike", "/api/companies?name@ilike=%25Z%25", ["Zeta"]],
    ["like with * alias", "/api/companies?name@like=Ac*", ["Acme", "acorn"]],
    ["ilike with _ wildcard", "/api/companies?name@ilike=Z_ta", ["Zeta"]],
    ["in", "/api/companies?id@in=1,3", ["Acme", "Zeta"]],
    ["is null", "/api/companies?sector@is=null", ["acorn"]],
    [
      "is notnull",
      "/api/companies?sector@is=notnull",
      ["Acme", "Zeta", "Beta"],
    ],
    ["and", "/api/companies?sector=tech&size@gt=10", ["Zeta"]],
    ["sort desc", "/api/companies?order=name.desc&limit=2", ["acorn", "Zeta"]],
    [
      "sort asc",
      "/api/companies?order=size.asc",
      ["Beta", "Acme", "acorn", "Zeta"],
    ],
    ["page 2", "/api/companies?limit=2&offset=2", ["Zeta", "Beta"]],
  ];
  it.each(cases)("%s", async (_label, url, expected) => {
    expect(await names(url)).toEqual(expected);
  });

  it("sets Content-Range with the total, not the page size", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/companies?limit=2&offset=1",
    });
    expect(res.headers["content-range"]).toBe("1-2/4");
  });

  it("sets Content-Range */total for an empty page", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/companies?name=nobody",
    });
    expect(res.json()).toEqual([]);
    expect(res.headers["content-range"]).toBe("*/0");
  });

  it("counts only matching rows in the total", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/companies?sector=tech&limit=1",
    });
    expect(res.headers["content-range"]).toBe("0-0/2");
  });

  it.each([
    "/api/companies?bogus=1",
    "/api/companies?size@gt=abc",
    "/api/companies?order=bogus",
    "/api/companies?limit=0",
    "/api/nonexistent",
    "/api/companies/abc",
  ])("returns 400 for %s", async (url) => {
    const res = await app.inject({ method: "GET", url });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ statusCode: 400, error: "Bad Request" });
  });
});

describe("SQL injection through filter keys and values", () => {
  beforeEach(seedCompanies);
  const attempts = [
    "/api/companies?name=" + encodeURIComponent("x' OR '1'='1"),
    "/api/companies?name=" + encodeURIComponent("'; drop table companies; --"),
    "/api/companies?name@ilike=" +
      encodeURIComponent("'; delete from companies; --"),
    "/api/companies?id@in=" +
      encodeURIComponent("1); drop table companies; --"),
    "/api/companies?" + encodeURIComponent('name" or 1=1 --') + "=a",
    "/api/companies?" +
      encodeURIComponent("name@eq; drop table companies") +
      "=a",
    "/api/companies?order=" + encodeURIComponent("name; drop table companies"),
    "/api/companies?size@gt=" + encodeURIComponent("1 or 1=1"),
  ];
  it.each(attempts)("never executes %s", async (url) => {
    const res = await app.inject({ method: "GET", url });
    if (res.statusCode === 200) {
      // A hostile value is data: it matches nothing and returns no row.
      expect(res.json()).toEqual([]);
    } else {
      expect(res.statusCode).toBe(400);
    }
    const left = db.prepare("select count(*) as n from companies").get() as {
      n: number;
    };
    expect(left.n).toBe(4);
  });

  it("does not leak SQL in error bodies", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/companies?order=bogus",
    });
    expect(res.body).not.toMatch(/select|sqlite/i);
  });
});

describe("create, read, update, delete", () => {
  it("creates a record and returns it with 201", async () => {
    const res = await post("/api/companies", { name: "Acme", size: 5 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      id: 1,
      name: "Acme",
      size: 5,
      custom_data: {},
    });
    const read = await app.inject({ method: "GET", url: "/api/companies/1" });
    expect(read.json()).toEqual(res.json());
  });

  it("passes custom_data and json columns through unchanged", async () => {
    for (const [key, type] of [
      ["vip", "boolean"],
      ["note", "text"],
    ]) {
      await post("/api/meta/fields", {
        entity: "companies",
        key,
        label: key,
        type,
      });
    }
    const custom = { vip: true, note: "é" };
    const res = await post("/api/companies", {
      name: "Acme",
      custom_data: custom,
      logo: { src: "x.png" },
    });
    expect(res.json()).toMatchObject({
      custom_data: custom,
      logo: { src: "x.png" },
    });

    const patched = await app.inject({
      method: "PATCH",
      url: "/api/companies/1",
      payload: { custom_data: { vip: false } },
    });
    expect(patched.json().custom_data).toEqual({ vip: false });
  });

  it("updates only the given fields", async () => {
    await post("/api/companies", { name: "Acme", sector: "tech" });
    const res = await app.inject({
      method: "PATCH",
      url: "/api/companies/1",
      payload: { name: "Acme 2", sector: null },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: "Acme 2", sector: null });
  });

  it("refreshes updated_at on deals", async () => {
    await post("/api/deals", { name: "D", stage: "new" });
    db.prepare(
      "update deals set updated_at = '2000-01-01T00:00:00.000Z'",
    ).run();
    const res = await app.inject({
      method: "PATCH",
      url: "/api/deals/1",
      payload: { stage: "won" },
    });
    expect(res.json().updated_at > "2000-01-01").toBe(true);
  });

  it("deletes a record and returns its last state", async () => {
    await post("/api/tags", { name: "hot", color: "red" });
    const res = await app.inject({ method: "DELETE", url: "/api/tags/1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 1, name: "hot" });
    const read = await app.inject({ method: "GET", url: "/api/tags/1" });
    expect(read.statusCode).toBe(404);
  });

  it.each([
    ["missing required field", "/api/companies", { size: 1 }],
    ["unknown field", "/api/companies", { name: "a", nope: 1 }],
    ["client-set id", "/api/companies", { name: "a", id: 9 }],
    ["client-set created_at", "/api/companies", { name: "a", created_at: "x" }],
    ["wrong type", "/api/companies", { name: "a", size: "big" }],
    ["null for required field", "/api/companies", { name: null }],
    [
      "custom_data not an object",
      "/api/companies",
      { name: "a", custom_data: [] },
    ],
    [
      "dangling foreign key is a client error",
      "/api/contact_notes",
      { contact_id: 99 },
    ],
  ])("rejects %s", async (_label, url, payload) => {
    const res = await post(url, payload);
    expect([400, 409]).toContain(res.statusCode);
    expect(audit()).toEqual([]);
  });

  it("returns 404 for a missing record on read, update and delete", async () => {
    for (const method of ["GET", "DELETE"] as const) {
      const res = await app.inject({ method, url: "/api/companies/42" });
      expect(res.statusCode).toBe(404);
    }
    const res = await app.inject({
      method: "PATCH",
      url: "/api/companies/42",
      payload: { name: "x" },
    });
    expect(res.statusCode).toBe(404);
  });

  it("refuses an empty update", async () => {
    await post("/api/companies", { name: "Acme" });
    const res = await app.inject({
      method: "PATCH",
      url: "/api/companies/1",
      payload: {},
    });
    expect(res.statusCode).toBe(400);
  });

  it("sends contact details nowhere without a session actor: a token gets 403 (C3)", async () => {
    db.prepare("insert into contact_refs (stalwart_id) values ('s1')").run();
    expect(
      (await app.inject({ method: "GET", url: "/api/contacts/1" })).statusCode,
    ).toBe(200);
    expect((await post("/api/contacts", { first_name: "a" })).statusCode).toBe(
      403,
    );
    expect(
      (await app.inject({ method: "DELETE", url: "/api/contacts/1" }))
        .statusCode,
    ).toBe(403);
    expect(audit()).toEqual([]);
  });
});

describe("audit log", () => {
  it("writes one row per mutation with before and after snapshots", async () => {
    await post("/api/companies", { name: "Acme" });
    await app.inject({
      method: "PATCH",
      url: "/api/companies/1",
      payload: { name: "B" },
    });
    await app.inject({ method: "DELETE", url: "/api/companies/1" });

    const rows = audit();
    expect(rows.map((r) => [r.action, r.entity, r.record_id])).toEqual([
      ["create", "companies", 1],
      ["update", "companies", 1],
      ["delete", "companies", 1],
    ]);
    expect(rows[0]).toMatchObject({ before_json: null });
    expect(JSON.parse(rows[0]!.after_json!)).toMatchObject({ name: "Acme" });
    expect(JSON.parse(rows[1]!.before_json!)).toMatchObject({ name: "Acme" });
    expect(JSON.parse(rows[1]!.after_json!)).toMatchObject({ name: "B" });
    expect(JSON.parse(rows[2]!.before_json!)).toMatchObject({ name: "B" });
    expect(rows[2]!.after_json).toBeNull();
  });

  it("writes nothing for reads", async () => {
    await app.inject({ method: "GET", url: "/api/companies" });
    expect(audit()).toEqual([]);
  });

  it("also audits the rows removed by a cascade, with their snapshot", async () => {
    await post("/api/companies", { name: "Acme" });
    db.prepare(
      "insert into contact_refs (stalwart_id, company_id) values ('s1', 1)",
    ).run();
    db.prepare("insert into tasks (contact_id, text) values (1, 'call')").run();
    await post("/api/deals", { name: "D", stage: "new", company_id: 1 });
    await post("/api/deal_notes", { deal_id: 1, text: "n" });

    await app.inject({ method: "DELETE", url: "/api/companies/1" });

    const deletes = audit().filter((r) => r.action === "delete");
    expect(deletes.map((r) => [r.entity, r.cause])).toEqual([
      ["deal_notes", "cascade:companies:1"],
      ["deals", "cascade:companies:1"],
      ["companies", null],
    ]);
  });

  it("keeps contacts, notes and tasks when their company is deleted, and audits the detach", async () => {
    await post("/api/companies", { name: "Acme" });
    db.prepare(
      "insert into contact_refs (stalwart_id, company_id) values ('s1', 1)",
    ).run();
    db.prepare("insert into tasks (contact_id, text) values (1, 'call')").run();
    db.prepare(
      "insert into contact_notes (contact_id, text) values (1, 'n')",
    ).run();

    const res = await app.inject({ method: "DELETE", url: "/api/companies/1" });

    expect(res.statusCode).toBe(200);
    expect(db.prepare("select id, company_id from contact_refs").all()).toEqual(
      [{ id: 1, company_id: null }],
    );
    expect(db.prepare("select count(*) as n from tasks").get()).toEqual({
      n: 1,
    });
    expect(db.prepare("select count(*) as n from contact_notes").get()).toEqual(
      {
        n: 1,
      },
    );
    const detach = audit().filter((r) => r.entity === "contacts");
    expect(detach).toHaveLength(1);
    expect(detach[0]).toMatchObject({
      action: "update",
      record_id: 1,
      cause: "detach:companies:1",
    });
    expect(JSON.parse(detach[0]!.before_json!)).toMatchObject({
      company_id: 1,
    });
    expect(JSON.parse(detach[0]!.after_json!)).toMatchObject({
      company_id: null,
    });
  });

  it("answers 413 when the body exceeds the 1 MiB limit", async () => {
    const res = await post("/api/companies", {
      name: "Big",
      custom_data: { blob: "x".repeat(1024 * 1024 + 1) },
    });
    expect(res.statusCode).toBe(413);
  });

  it("is append-only", () => {
    db.prepare(
      "insert into audit_log (action, entity, record_id) values ('create','x',1)",
    ).run();
    expect(() => db.prepare("update audit_log set entity = 'y'").run()).toThrow(
      /append-only/,
    );
    expect(() => db.prepare("delete from audit_log").run()).toThrow(
      /append-only/,
    );
  });

  it("rolls the mutation back when the audit write fails", async () => {
    db.exec("alter table audit_log rename to audit_log_gone");
    const res = await post("/api/companies", { name: "Acme" });
    expect(res.statusCode).toBe(500);
    expect(res.json().message).toBe("Internal Server Error");
    const n = db.prepare("select count(*) as n from companies").get() as {
      n: number;
    };
    expect(n.n).toBe(0);
  });
});

describe("registry matches the schema", () => {
  it.each(Object.entries(ENTITIES))("%s", (name, entity) => {
    const info = db.prepare(`pragma table_info("${entity.table}")`).all() as {
      name: string;
      notnull: number;
      dflt_value: string | null;
    }[];
    expect(Object.keys(entity.columns).sort()).toEqual(
      info.map((c) => c.name).sort(),
    );
    for (const column of info) {
      const def = (
        entity.columns as Record<
          string,
          { required?: boolean; readOnly?: boolean }
        >
      )[column.name]!;
      const mustBeGiven =
        column.notnull === 1 &&
        column.dflt_value === null &&
        column.name !== "id";
      expect(Boolean(def.required), `${name}.${column.name} required`).toBe(
        mustBeGiven,
      );
    }
    const fks = new Set<string>();
    const detached = new Set<string>();
    for (const [other, e] of Object.entries(ENTITIES)) {
      for (const fk of db
        .prepare(`pragma foreign_key_list("${e.table}")`)
        .all() as {
        table: string;
        from: string;
        on_delete: string;
      }[]) {
        if (fk.table === entity.table && fk.on_delete === "CASCADE")
          fks.add(`${other}.${fk.from}`);
        if (fk.table === entity.table && fk.on_delete === "SET NULL")
          detached.add(`${other}.${fk.from}`);
      }
    }
    const declaredDetach = new Set(
      (
        (
          entity as {
            children?: { entity: string; column: string; onDelete?: string }[];
          }
        ).children ?? []
      )
        .filter((c) => c.onDelete === "detach")
        .map((c) => `${c.entity}.${c.column}`),
    );
    expect(declaredDetach).toEqual(detached);
    const declared = new Set(
      (
        (
          entity as {
            children?: { entity: string; column: string; onDelete?: string }[];
          }
        ).children ?? []
      )
        .filter((c) => c.onDelete !== "detach")
        .map((c) => `${c.entity}.${c.column}`),
    );
    expect(declared).toEqual(fks);
  });
});

describe("list: q text search (HTTP)", () => {
  const names = async (url: string) => {
    const res = await app.inject({ method: "GET", url });
    expect(res.statusCode).toBe(200);
    return (res.json() as { name: string }[]).map((r) => r.name);
  };
  const insert = (name: string, city: string | null, sector: string | null) =>
    db
      .prepare("insert into companies (name, city, sector) values (?, ?, ?)")
      .run(name, city, sector);

  it("matches each word in any search column", async () => {
    insert("Zebra Corp", "Nantes", null);
    insert("Other", "Zebraville", null);
    insert("Unrelated", "Lille", null);
    expect(await names("/api/companies?q=zebra&order=name.asc")).toEqual([
      "Other",
      "Zebra Corp",
    ]);
    expect(await names("/api/companies?q=zebra%20nantes")).toEqual([
      "Zebra Corp",
    ]);
  });

  it("does not search columns outside the declared list", async () => {
    insert("Plain", "Lille", "mining");
    expect(await names("/api/companies?q=mining")).toEqual([]);
  });

  it("reports the exact total beyond 1000 rows", async () => {
    const add = db.prepare("insert into companies (name) values (?)");
    db.transaction(() => {
      for (let i = 0; i < 1200; i++) add.run(`Bulk ${i}`);
      add.run("Other");
    })();
    const res = await app.inject({
      method: "GET",
      url: "/api/companies?q=bulk&limit=10&offset=1100",
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-range"]).toBe("1100-1109/1200");
  });

  it("treats % _ and backslash as plain characters", async () => {
    insert("100% Pure", null, null);
    insert("1000 Pure", null, null);
    insert("a_b", null, null);
    insert("axb", null, null);
    insert("c\\d", null, null);
    expect(await names("/api/companies?q=100%25")).toEqual(["100% Pure"]);
    expect(await names("/api/companies?q=a_b")).toEqual(["a_b"]);
    expect(await names("/api/companies?q=c%5Cd")).toEqual(["c\\d"]);
  });

  it("combines with other filters by AND", async () => {
    insert("Zebra One", "Nantes", "tech");
    insert("Zebra Two", "Nantes", "retail");
    expect(await names("/api/companies?q=zebra&sector=tech")).toEqual([
      "Zebra One",
    ]);
  });

  it("answers 400 for an entity without search columns", async () => {
    const res = await app.inject({ method: "GET", url: "/api/tags?q=x" });
    expect(res.statusCode).toBe(400);
  });
});
