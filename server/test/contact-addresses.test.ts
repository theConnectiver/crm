import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  addressDrift,
  normalizeAddress,
  rebuildAddresses,
  resolveAddress,
} from "../src/contacts/addresses.ts";
import { migrate } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import { ENTITIES } from "../src/records/entities.ts";
import {
  applyCard,
  compareMirror,
  repairMirror,
} from "../src/stalwart/reconcile.ts";
import type { ContactCard } from "../src/stalwart/client.ts";
import { makeContactsApp } from "./contacts-helpers.ts";
import { tempDir } from "./helpers.ts";

type Ctx = Awaited<ReturnType<typeof makeContactsApp>>;
let ctx: Ctx | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const rows = (db: Ctx["db"], contactId: number) =>
  db
    .prepare(
      "select address_norm, is_primary, kind from contact_addresses where contact_id = ? order by address_norm",
    )
    .all(contactId);

const card = (id: string, ...addresses: string[]): ContactCard =>
  ({
    id,
    "@type": "Card",
    version: "1.0",
    name: {
      "@type": "Name",
      components: [{ "@type": "NameComponent", kind: "given", value: id }],
    },
    emails: Object.fromEntries(
      addresses.map((address, i) => [
        `e${i}`,
        { "@type": "EmailAddress", address },
      ]),
    ),
  }) as unknown as ContactCard;

describe("normalizeAddress", () => {
  it.each([
    ["  Ada@Example.COM ", "ada@example.com"],
    ["ada+news@example.com", "ada+news@example.com"],
    ["a.d.a@example.com", "a.d.a@example.com"],
    ["ada@bücher.example", "ada@xn--bcher-kva.example"],
    ["not an address", ""],
    ["@example.com", ""],
    ["ada@", ""],
  ])("maps %j to %j", (raw, expected) => {
    expect(normalizeAddress(raw)).toBe(expected);
  });
});

describe("migration 0026", () => {
  it("backfills every contact from email_jsonb, first address primary", () => {
    const dir = tempDir();
    mkdirSync(dir, { recursive: true });
    const db = openDatabase(join(dir, "m.db"));
    // Everything before 0026, then data, then 0026 on its own.
    const all = join(import.meta.dirname, "..", "migrations");
    const before = join(dir, "before");
    mkdirSync(before);

    for (const f of readdirSync(all)) {
      if (f < "0026")
        writeFileSync(join(before, f), readFileSync(join(all, f)));
    }
    migrate(db, before);
    db.prepare(
      "insert into contact_refs (stalwart_id, email_jsonb) values ('a', ?), ('b', null), ('c', ?)",
    ).run(
      JSON.stringify([
        { email: " Ada@X.example ", type: "Work" },
        { email: "ada@x.example" },
        { email: "ada+t@x.example", type: "Home" },
      ]),
      JSON.stringify([{ email: "ada@x.example" }]),
    );
    const applied = migrate(db);
    expect(applied).toContain("0026_contact_addresses.sql");
    expect(
      db
        .prepare(
          "select contact_id, address_norm, is_primary, kind from contact_addresses order by contact_id, address_norm",
        )
        .all(),
    ).toEqual([
      {
        contact_id: 1,
        address_norm: "ada+t@x.example",
        is_primary: 0,
        kind: "Home",
      },
      {
        contact_id: 1,
        address_norm: "ada@x.example",
        is_primary: 1,
        kind: "Work",
      },
      {
        contact_id: 3,
        address_norm: "ada@x.example",
        is_primary: 1,
        kind: "Other",
      },
    ]);
    db.close();
  });

  it("skips malformed-shaped email_jsonb without aborting and keeps valid rows", () => {
    const dir = tempDir();
    const db = openDatabase(join(dir, "bad.db"));
    const all = join(import.meta.dirname, "..", "migrations");
    const before = join(dir, "before");
    mkdirSync(before);
    for (const f of readdirSync(all)) {
      if (f < "0026")
        writeFileSync(join(before, f), readFileSync(join(all, f)));
    }
    migrate(db, before);
    const insert = db.prepare(
      "insert into contact_refs (stalwart_id, email_jsonb) values (?, ?)",
    );
    // Empty and non-JSON text are rejected by the column CHECK (json_valid), so
    // only valid JSON of the wrong shape can reach the backfill.
    insert.run("emptyArray", "[]");
    insert.run("strings", JSON.stringify(["a@b.c"]));
    insert.run("object", JSON.stringify({ email: "o@b.c" }));
    insert.run("scalar", "42");
    insert.run(
      "mixed",
      JSON.stringify([
        null,
        "x@b.c",
        7,
        { email: 5 },
        { email: "ok@b.c", type: "Work" },
      ]),
    );
    insert.run("valid", JSON.stringify([{ email: "Good@B.c" }]));
    expect(() => migrate(db)).not.toThrow();
    const byStalwart = (id: string) =>
      db
        .prepare(
          "select a.address_norm, a.is_primary, a.kind from contact_addresses a join contact_refs c on c.id = a.contact_id where c.stalwart_id = ?",
        )
        .all(id);
    for (const id of ["emptyArray", "strings", "object", "scalar"]) {
      expect(byStalwart(id)).toEqual([]);
    }
    expect(byStalwart("mixed")).toEqual([
      { address_norm: "ok@b.c", is_primary: 1, kind: "Work" },
    ]);
    expect(byStalwart("valid")).toEqual([
      { address_norm: "good@b.c", is_primary: 1, kind: "Other" },
    ]);
    // The JS reader tolerates the same shapes, so no drift is reported.
    expect(addressDrift(db).size).toBe(0);
    db.close();
  });

  it("backfills 10 000 contacts in under 5 seconds", () => {
    const dir = tempDir();
    const db = openDatabase(join(dir, "big.db"));
    const all = join(import.meta.dirname, "..", "migrations");
    const before = join(dir, "before");
    mkdirSync(before);

    for (const f of readdirSync(all)) {
      if (f < "0026")
        writeFileSync(join(before, f), readFileSync(join(all, f)));
    }
    migrate(db, before);
    const insert = db.prepare(
      "insert into contact_refs (stalwart_id, email_jsonb) values (?, ?)",
    );
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++) {
        insert.run(
          `s${i}`,
          JSON.stringify([
            { email: `c${i}@x.example`, type: "Work" },
            { email: `alt${i}@x.example` },
          ]),
        );
      }
    })();
    migrate(db);
    // Time only the backfill statement (best of 2), not the whole migration run.
    const backfill = readFileSync(
      join(all, "0026_contact_addresses.sql"),
      "utf8",
    ).slice(
      readFileSync(join(all, "0026_contact_addresses.sql"), "utf8").indexOf(
        "insert into contact_addresses",
      ),
    );
    const timings: number[] = [];
    for (let run = 0; run < 2; run++) {
      db.exec("delete from contact_addresses");
      const start = performance.now();
      db.exec(backfill);
      timings.push(performance.now() - start);
    }
    expect(
      (
        db.prepare("select count(*) as n from contact_addresses").get() as {
          n: number;
        }
      ).n,
    ).toBe(20_000);
    expect(Math.min(...timings)).toBeLessThan(5000);
    db.close();
  });
});

describe("mirror writes keep contact_addresses consistent", () => {
  it("rewrites the addresses when the card changes and drops them with the contact", () => {
    const db = openDatabase(join(tempDir(), "s.db"));
    migrate(db);
    applyCard(db, card("s1", "Ada@X.example", "ada+t@x.example"), "1", "t");
    const id = (
      db.prepare("select id from contact_refs").get() as { id: number }
    ).id;
    expect(rows(db, id)).toEqual([
      { address_norm: "ada+t@x.example", is_primary: 0, kind: "Other" },
      { address_norm: "ada@x.example", is_primary: 1, kind: "Other" },
    ]);
    // The edited address replaces the old one.
    applyCard(db, card("s1", "ada@y.example"), "2", "t");
    expect(rows(db, id)).toEqual([
      { address_norm: "ada@y.example", is_primary: 1, kind: "Other" },
    ]);
    db.prepare("delete from contact_refs where id = ?").run(id);
    expect(
      (
        db.prepare("select count(*) as n from contact_addresses").get() as {
          n: number;
        }
      ).n,
    ).toBe(0);
    db.close();
  });

  it("rolls the mirror row back when the address rebuild fails", () => {
    const db = openDatabase(join(tempDir(), "r.db"));
    migrate(db);
    db.exec(
      `create trigger boom before insert on contact_addresses begin select raise(abort, 'boom'); end`,
    );
    expect(() => applyCard(db, card("s1", "ada@x.example"), "1", "t")).toThrow(
      /boom/,
    );
    expect(
      (
        db.prepare("select count(*) as n from contact_refs").get() as {
          n: number;
        }
      ).n,
    ).toBe(0);
    db.close();
  });

  it("reconcile reports and repairs drift in the table", () => {
    const db = openDatabase(join(tempDir(), "d.db"));
    migrate(db);
    const cards = [card("s1", "ada@x.example")];
    applyCard(db, cards[0]!, "1", "t");
    const id = (
      db.prepare("select id from contact_refs").get() as { id: number }
    ).id;
    db.prepare("delete from contact_addresses where contact_id = ?").run(id);
    db.prepare(
      "insert into contact_addresses (contact_id, address_norm) values (?, 'stale@x.example')",
    ).run(id);
    expect(addressDrift(db)).toEqual(new Set([id]));
    const report = compareMirror(db, cards, "t");
    expect(report.mismatched).toEqual([
      { stalwartId: "s1", contactId: id, fields: ["contact_addresses"] },
    ]);
    repairMirror(db, cards, report, "1", "t");
    expect(rows(db, id)).toEqual([
      { address_norm: "ada@x.example", is_primary: 1, kind: "Other" },
    ]);
    expect(compareMirror(db, cards, "t").mismatched).toEqual([]);
    db.close();
  });
});

describe("resolveAddress", () => {
  it("resolves any form of an address and flags two holders, oldest wins", () => {
    const db = openDatabase(join(tempDir(), "q.db"));
    migrate(db);
    const insert = db.prepare(
      "insert into contact_refs (stalwart_id) values (?)",
    );
    const first = Number(insert.run("a").lastInsertRowid);
    const second = Number(insert.run("b").lastInsertRowid);
    rebuildAddresses(
      db,
      second,
      JSON.stringify([{ email: "shared@x.example" }]),
    );
    rebuildAddresses(
      db,
      first,
      JSON.stringify([
        { email: "shared@x.example" },
        { email: "solo@x.example" },
      ]),
    );
    expect(resolveAddress(db, " SHARED@x.example ")).toEqual({
      contactId: first,
      ambiguous: true,
    });
    expect(resolveAddress(db, "solo@x.example")).toEqual({
      contactId: first,
      ambiguous: false,
    });
    expect(resolveAddress(db, "nobody@x.example")).toBeNull();
    expect(resolveAddress(db, "garbage")).toBeNull();
    db.close();
  });
});

describe("contact write-through and merge", () => {
  it("create, edit and merge keep the table in step with the contact", async () => {
    ctx = await makeContactsApp();
    const c = ctx;
    const created = await c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: c.a.headers,
      payload: {
        first_name: "Ada",
        email_jsonb: [{ email: "Ada@X.example", type: "Work" }],
      },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as number;
    expect(rows(c.db, id)).toEqual([
      { address_norm: "ada@x.example", is_primary: 1, kind: "Work" },
    ]);

    const edited = await c.app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: c.a.headers,
      payload: { email_jsonb: [{ email: "ada@new.example", type: "Home" }] },
    });
    expect(edited.statusCode).toBe(200);
    expect(rows(c.db, id)).toEqual([
      { address_norm: "ada@new.example", is_primary: 1, kind: "Home" },
    ]);

    const loser = c.seedContact("Ada", "L.", "countess@y.example");
    const merged = await c.app.inject({
      method: "POST",
      url: "/api/contacts/merge",
      headers: c.a.headers,
      payload: { loser_id: loser.id, winner_id: id },
    });
    expect(merged.statusCode).toBe(200);
    expect(rows(c.db, loser.id)).toEqual([]);
    expect(rows(c.db, id)).toEqual([
      { address_norm: "ada@new.example", is_primary: 1, kind: "Home" },
      { address_norm: "countess@y.example", is_primary: 0, kind: "Other" },
    ]);
    expect(resolveAddress(c.db, "countess@y.example")?.contactId).toBe(id);
  });

  it("is not an entity and not reachable through the records routes or exports", async () => {
    ctx = await makeContactsApp();
    expect(Object.keys(ENTITIES)).not.toContain("contact_addresses");
    expect(Object.values(ENTITIES).map((e) => e.table)).not.toContain(
      "contact_addresses",
    );
    for (const url of [
      "/api/contact_addresses",
      "/api/contact-addresses",
      "/api/export/contact_addresses",
    ]) {
      const res = await ctx.app.inject({
        method: "GET",
        url,
        headers: ctx.a.headers,
      });
      expect([400, 404]).toContain(res.statusCode);
    }
  });
});
