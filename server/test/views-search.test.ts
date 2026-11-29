import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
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

const get = async (url: string) => {
  const res = await app.inject({ method: "GET", url });
  return { status: res.statusCode, body: res.json() };
};
const run = (sql: string, ...params: unknown[]) =>
  db.prepare(sql).run(...(params as never[]));

/** 2 companies, 3 contacts (one open and one done task), 2 deals, notes. */
function seed() {
  run(
    "insert into companies (id, name, sector, created_at) values (1, 'Acme', 'tech', '2026-01-01T00:00:00Z')",
  );
  run(
    "insert into companies (id, name, sector, created_at) values (2, 'Zeta', 'retail', '2026-01-02T00:00:00Z')",
  );
  const contact = (
    id: number,
    first: string,
    last: string,
    company: number | null,
    extra = "",
  ) =>
    run(
      `insert into contact_refs (id, stalwart_id, first_name, last_name, company_id, first_seen, email_jsonb, background) values (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      `s${id}`,
      first,
      last,
      company,
      `2026-02-0${id}T00:00:00Z`,
      JSON.stringify([{ email: `${first}@acme.fr`, type: "Work" }]),
      extra,
    );
  contact(1, "john", "doe", 1);
  contact(2, "alice", "martin", 1, "met John Doe at a fair");
  contact(3, "bob", "lone", null);
  run(
    "insert into tasks (contact_id, text, done_date) values (1, 'call john', null)",
  );
  run(
    "insert into tasks (contact_id, text, done_date) values (1, 'old task', '2026-03-01')",
  );
  run(
    "insert into deals (id, name, company_id, stage) values (1, 'Big deal', 1, 'won')",
  );
  run(
    "insert into deals (id, name, company_id, stage, archived_at) values (2, 'Old john deal', 1, 'lost', '2026-03-01')",
  );
  run(
    "insert into contact_notes (contact_id, text, date) values (1, 'john likes tea', '2026-04-01T00:00:00Z')",
  );
  run(
    "insert into deal_notes (deal_id, text, date) values (1, 'john signed', '2026-04-02T00:00:00Z')",
  );
  run(
    "insert into deal_notes (deal_id, text, date) values (2, 'john archived note', '2026-04-03T00:00:00Z')",
  );
}

describe("summary views", () => {
  beforeEach(seed);

  it("companies_summary counts deals and contacts per company", async () => {
    const { body } = await get("/api/companies_summary?order=id.asc");
    expect(
      body.map((c: Record<string, unknown>) => [
        c.name,
        c.nb_deals,
        c.nb_contacts,
      ]),
    ).toEqual([
      ["Acme", 2, 2],
      ["Zeta", 0, 0],
    ]);
  });

  it("contacts_summary counts open tasks only and joins the company name", async () => {
    const { body } = await get("/api/contacts_summary?order=id.asc");
    expect(
      body.map((c: Record<string, unknown>) => [
        c.id,
        c.nb_tasks,
        c.company_name,
      ]),
    ).toEqual([
      [1, 1, "Acme"],
      [2, 0, "Acme"],
      [3, 0, null],
    ]);
    expect(body[0].email_fts).toBe('["john@acme.fr"]');
  });

  it("summaries are read-only", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/companies_summary",
      payload: { name: "x" },
    });
    expect(res.statusCode).toBe(405);
  });
});

describe("activity log", () => {
  beforeEach(seed);

  it("holds one row per created record, newest first, with decoded payloads", async () => {
    const { body } = await get("/api/activity?limit=200");
    expect(body).toHaveLength(2 + 3 + 1 + 2 + 2); // companies, contacts, contact note, deals, deal notes
    const counts = body.reduce(
      (acc: Record<string, number>, a: { type: string }) => {
        acc[a.type] = (acc[a.type] ?? 0) + 1;
        return acc;
      },
      {},
    );
    expect(counts).toEqual({
      "company.created": 2,
      "contact.created": 3,
      "contactNote.created": 1,
      "deal.created": 2,
      "dealNote.created": 2,
    });
    const dates = body.map((a: { date: string }) => a.date);
    expect(dates).toEqual([...dates].sort().reverse());
    const company = body.find(
      (a: { id: string }) => a.id === "company.1.created",
    );
    expect(company.company.name).toBe("Acme");
    expect(company.contact).toBeNull();
    const note = body.find(
      (a: { id: string }) => a.id === "contactNote.1.created",
    );
    expect(note.company_id).toBe(1);
  });

  it("filters by company and paginates", async () => {
    const all = (await get("/api/activity?company_id=1&limit=200")).body;
    expect(all.every((a: { company_id: number }) => a.company_id === 1)).toBe(
      true,
    );
    const page = (await get("/api/activity?company_id=1&limit=2&offset=1"))
      .body;
    expect(page.map((a: { id: string }) => a.id)).toEqual(
      all.slice(1, 3).map((a: { id: string }) => a.id),
    );
  });

  it("rejects a bad limit", async () => {
    expect((await get("/api/activity?limit=0")).status).toBe(400);
  });
});

describe("global search", () => {
  beforeEach(seed);
  const hits = async (qs: string) =>
    (await get(`/api/search?${qs}`)).body.map(
      (r: { resource: string; record_id: number }) =>
        `${r.resource}:${r.record_id}`,
    );

  it("ranks a name match before a mention in another field", async () => {
    const found = await hits("q=john%20doe&resources=contacts");
    expect(found).toEqual(["contacts:1", "contacts:2"]);
  });

  it("requires every word, in any order", async () => {
    expect(await hits("q=doe%20john&resources=contacts")).toEqual([
      "contacts:1",
      "contacts:2",
    ]);
    expect(await hits("q=john%20lone&resources=contacts")).toEqual([]);
  });

  it("searches emails and is case insensitive", async () => {
    expect(await hits("q=ALICE%40ACME&resources=contacts")).toEqual([
      "contacts:2",
    ]);
  });

  it("leaves out done tasks, archived deals and their notes", async () => {
    const found = await hits("q=john");
    expect(found).toContain("tasks:1");
    expect(found).not.toContain("tasks:2");
    expect(found).not.toContain("deals:2");
    expect(found).not.toContain("deal_notes:2");
    expect(found).toContain("deal_notes:1");
  });

  it("caps each resource separately, not the whole result", async () => {
    for (let i = 0; i < 5; i++) {
      run(
        "insert into contact_notes (contact_id, text, date) values (1, 'cap word', ?)",
        `2026-05-0${i + 1}T00:00:00Z`,
      );
    }
    run(
      "insert into companies (name, created_at) values ('Capword Inc', '2020-01-01T00:00:00Z')",
    );
    const rows = (await get("/api/search?q=cap&max_results=2")).body as {
      resource: string;
    }[];
    const per = (r: string) => rows.filter((x) => x.resource === r).length;
    expect(per("contact_notes")).toBe(2);
    expect(per("companies")).toBe(1);
  });

  it("keeps the newest rows when capping notes", async () => {
    for (let i = 1; i <= 3; i++) {
      run(
        "insert into contact_notes (contact_id, text, date) values (1, 'cap word', ?)",
        `2026-05-0${i}T00:00:00Z`,
      );
    }
    const rows = (
      await get("/api/search?q=cap&resources=contact_notes&max_results=2")
    ).body as { date: string }[];
    expect(rows.map((r) => r.date)).toEqual([
      "2026-05-03T00:00:00Z",
      "2026-05-02T00:00:00Z",
    ]);
  });

  it("caps max_results at 200", async () => {
    const insert = db.prepare(
      "insert into contact_notes (contact_id, text) values (1, 'bulk')",
    );
    db.transaction(() => {
      for (let i = 0; i < 230; i++) insert.run();
    })();
    const rows = (await get("/api/search?q=bulk&max_results=1000")).body;
    expect(rows).toHaveLength(200);
  });

  it("returns an empty list for a blank query and treats % as plain text", async () => {
    expect((await get("/api/search?q=%20%20")).body).toEqual([]);
    expect((await get("/api/search?q=%25")).body).toEqual([]);
  });

  it("returns display fields: subtitle, ids and content", async () => {
    const [row] = (await get("/api/search?q=alice&resources=contacts")).body;
    expect(row).toMatchObject({
      title: "alice martin",
      subtitle: "Acme",
      contact_id: 2,
      deal_id: null,
    });
    expect(row.content).toContain("alice@acme.fr");
  });

  it("rejects an unknown resource and a missing query", async () => {
    expect((await get("/api/search?q=a&resources=users")).status).toBe(400);
    expect((await get("/api/search")).status).toBe(400);
  });

  it("is not shadowed by the generic entity route", async () => {
    expect(
      (await get("/api/search?q=acme&resources=companies")).body[0].title,
    ).toBe("Acme");
  });
});
