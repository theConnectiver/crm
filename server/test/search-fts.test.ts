import { mkdtempSync, copyFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrate, defaultMigrationsDir } from "../src/db/migrate.ts";
import { openDatabase, type Db } from "../src/db/open.ts";
import { globalSearch } from "../src/records/search.ts";
import { rebuildSearchIndex } from "../src/search/ftsDocs.ts";

const SEARCH_BUDGET_MS = 1500; // generous: 10 000 rows answer in a few ms locally

let db: Db;
beforeEach(() => {
  db = openDatabase(join(mkdtempSync(join(tmpdir(), "fts-")), "db.sqlite"));
  migrate(db);
});
afterEach(() => db.close());

const addCompany = (name: string, city = "") =>
  db.prepare("insert into companies (name, city) values (?, ?)").run(name, city)
    .lastInsertRowid as number;
const titles = (q: string) => globalSearch(db, q).map((r) => r.title);
const indexDump = () =>
  db
    .prepare("select rowid, name, content from search_fts order by rowid")
    .all();

describe("FTS5 global search", () => {
  it("finds an accented name from the unaccented query and the reverse", () => {
    addCompany("Hélène Conseil");
    addCompany("Zoe Atelier", "Besançon");
    expect(titles("Helene")).toEqual(["Hélène Conseil"]);
    expect(titles("hélène")).toEqual(["Hélène Conseil"]);
    expect(titles("besancon")).toEqual(["Zoe Atelier"]);
  });

  it("matches the start of a word", () => {
    addCompany("Boulangerie Dupont");
    expect(titles("boulan")).toEqual(["Boulangerie Dupont"]);
    expect(titles("boulan dup")).toEqual(["Boulangerie Dupont"]);
    expect(titles("ulangerie")).toEqual([]);
  });

  it("keeps the index in sync on update and delete", () => {
    const id = addCompany("Alpha");
    db.prepare("update companies set name = 'Omega' where id = ?").run(id);
    expect(titles("alpha")).toEqual([]);
    expect(titles("omega")).toEqual(["Omega"]);
    db.prepare("delete from companies where id = ?").run(id);
    expect(titles("omega")).toEqual([]);
  });

  it("repopulates an emptied index with a rebuild, identical to the trigger-built one", () => {
    addCompany("Hélène Conseil", "Lyon");
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name, last_name, email_jsonb) values ('s1', 'Zoé', 'Martin', '[{\"email\":\"zoe@x.fr\"}]')",
    ).run();
    db.prepare(
      "insert into contact_notes (contact_id, text) values (1, 'rendez-vous café')",
    ).run();
    const built = indexDump();
    expect(built).toHaveLength(3);

    db.exec("delete from search_fts");
    expect(titles("helene")).toEqual([]);
    rebuildSearchIndex(db);

    expect(indexDump()).toEqual(built);
    expect(titles("cafe")).toHaveLength(1);
  });

  it("indexes a contact whose email column has an unexpected JSON shape", () => {
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name, email_jsonb) values ('s1', 'Zoé', '[\"plain@x.fr\", 7]')",
    ).run();
    rebuildSearchIndex(db);
    expect(titles("zoe")).toHaveLength(1);
  });

  it("answers within the budget over 10 000 rows", () => {
    const insert = db.prepare(
      "insert into companies (name, city) values (?, ?)",
    );
    db.transaction(() => {
      for (let i = 0; i < 10_000; i++)
        insert.run(
          `Société ${i} Générale`,
          i === 9_999 ? "Needleville" : "Paris",
        );
    })();
    const start = performance.now();
    const hits = titles("needlev");
    const elapsed = performance.now() - start;
    expect(hits).toEqual(["Société 9999 Générale"]);
    expect(elapsed).toBeLessThan(SEARCH_BUDGET_MS);
  });

  it("indexes quotes, sequences and tags, keeps them in sync and survives a rebuild", () => {
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values ('s1', 'a@x.test', 'user', 0)",
    ).run();
    const deal = Number(
      db
        .prepare("insert into deals (name, stage) values ('Acme', 'lead')")
        .run().lastInsertRowid,
    );
    const quote = Number(
      db
        .prepare(
          "insert into quotes (deal_id, number, status, issued_on, notes, created_at) values (?, 'DEV-2026-0042', 'sent', '2026-12-01', 'Acompte due', 1767225600000)",
        )
        .run(deal).lastInsertRowid,
    );
    const sequence = Number(
      db
        .prepare(
          "insert into sequences (owner_id, name, created_at) values (1, 'Relance Acme', 1767225600000)",
        )
        .run().lastInsertRowid,
    );
    const tag = Number(
      db
        .prepare("insert into tags (name, color) values ('VIP', '#ff0000')")
        .run().lastInsertRowid,
    );

    expect(titles("acompte")).toEqual(["DEV-2026-0042"]);
    expect(titles("dev 2026 0042")).toEqual(["DEV-2026-0042"]);
    expect(titles("vip")).toEqual(["VIP"]);
    // Sequences are own data: no viewer matches nothing, a non-admin viewer
    // matches only their own rows, the super-admin matches all.
    expect(globalSearch(db, "relance")).toEqual([]);
    const asOwner = { userId: 1, superAdmin: false };
    expect(
      globalSearch(db, "relance", undefined, undefined, asOwner).map(
        (r) => r.title,
      ),
    ).toEqual(["Relance Acme"]);
    expect(
      globalSearch(db, "relance", undefined, undefined, {
        userId: 2,
        superAdmin: false,
      }),
    ).toEqual([]);
    expect(
      globalSearch(db, "relance", undefined, undefined, {
        userId: 2,
        superAdmin: true,
      }).map((r) => r.title),
    ).toEqual(["Relance Acme"]);

    db.prepare("update tags set name = 'Gold' where id = ?").run(tag);
    expect(titles("vip")).toEqual([]);
    expect(titles("gold")).toEqual(["Gold"]);
    db.prepare("delete from quotes where id = ?").run(quote);
    expect(titles("acompte")).toEqual([]);
    db.prepare("delete from sequences where id = ?").run(sequence);
    expect(globalSearch(db, "relance", undefined, undefined, asOwner)).toEqual(
      [],
    );

    const built = indexDump();
    db.exec("delete from search_fts");
    rebuildSearchIndex(db);
    expect(indexDump()).toEqual(built);
  });
});

describe("migration 0041 on an existing database", () => {
  it("indexes rows that existed before it ran", () => {
    const dir = mkdtempSync(join(tmpdir(), "mig-"));
    for (const f of readdirSync(defaultMigrationsDir))
      if (f < "0041") copyFileSync(join(defaultMigrationsDir, f), join(dir, f));
    const old = openDatabase(join(dir, "db.sqlite"));
    migrate(old, dir);
    old.prepare("insert into companies (name) values ('Élodie SA')").run();

    expect(migrate(old)).toEqual(
      expect.arrayContaining([
        "0041_search_fts.sql",
        "0042_assistant_config.sql",
        "0043_approval_risk.sql",
        "0044_token_owner.sql",
      ]),
    );
    expect(globalSearch(old, "elodie").map((r) => r.title)).toEqual([
      "Élodie SA",
    ]);
    old.close();
  });
});
