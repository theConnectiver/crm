import { afterEach, describe, expect, it } from "vitest";
import { globalSearch } from "../src/records/search.ts";
import { rebuildSearchIndex } from "../src/search/ftsDocs.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const FIELDS = [
  { key: "nom", label: "Nom", type: "text", required: true },
  { key: "montant", label: "Montant", type: "number" },
  { key: "echeance", label: "Échéance", type: "date" },
  {
    key: "etat",
    label: "État",
    type: "choice",
    options: ["ouvert", "clos"],
  },
  { key: "contact", label: "Contact", type: "link", target: "contact" },
  { key: "societe", label: "Société", type: "link", target: "company" },
  { key: "affaire", label: "Affaire", type: "link", target: "deal" },
];

async function setup() {
  const c = await makeCalendarApp();
  ctx = c;
  const call = (
    who: typeof c.root,
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: Record<string, unknown>,
  ) => c.app.inject({ method, url, headers: who.headers, payload });
  const define = (extra: Record<string, unknown> = {}) =>
    call(c.root, "POST", "/api/objects", {
      key: "contrat",
      label: "Contrat",
      label_plural: "Contrats",
      fields: FIELDS,
      ...extra,
    });
  const contactId = Number(
    c.db
      .prepare(
        "insert into contact_refs (stalwart_id, first_name, last_name) values ('s1', 'Camille', 'Martin')",
      )
      .run().lastInsertRowid,
  );
  return { ...c, call, define, contactId };
}

describe("custom object definitions", () => {
  it("lets the super-admin define an object and refuses a plain user", async () => {
    const t = await setup();
    expect(
      (
        await t.call(t.a, "POST", "/api/objects", {
          key: "contrat",
          label: "Contrat",
          label_plural: "Contrats",
        })
      ).statusCode,
    ).toBe(403);
    const res = await t.define();
    expect(res.statusCode).toBe(201);
    const list = await t.call(t.a, "GET", "/api/objects");
    expect(list.json()).toMatchObject([
      { key: "contrat", label: "Contrat", record_count: 0 },
    ]);
    expect((await t.define()).statusCode).toBe(409);
  });

  it("rejects an invalid field list and a type change", async () => {
    const t = await setup();
    const bad = await t.define({
      fields: [{ key: "etat", label: "État", type: "choice" }],
    });
    expect(bad.statusCode).toBe(422);
    expect(
      (await t.define({ fields: [{ key: "id", label: "Id", type: "text" }] }))
        .statusCode,
    ).toBe(422);
    await t.define();
    const change = await t.call(t.root, "PATCH", "/api/objects/contrat", {
      fields: [{ key: "nom", label: "Nom", type: "number" }],
    });
    expect(change.statusCode).toBe(422);
  });

  it("asks for confirmation before deleting an object with records, then audits it", async () => {
    const t = await setup();
    await t.define();
    await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: { nom: "Contrat Martin" },
    });
    const refused = await t.call(t.root, "DELETE", "/api/objects/contrat");
    expect(refused.statusCode).toBe(409);
    expect(refused.json().message).toContain("1 record");
    const ok = await t.call(
      t.root,
      "DELETE",
      "/api/objects/contrat?confirm=true",
    );
    expect(ok.statusCode).toBe(200);
    expect(
      t.db.prepare("select count(*) as n from custom_records").get(),
    ).toEqual({ n: 0 });
    expect(globalSearch(t.db, "martin", ["custom_records"])).toEqual([]);
    const audit = t.db
      .prepare(
        "select action, cause from audit_log where entity = 'meta:objects' order by id desc limit 1",
      )
      .get();
    expect(audit).toEqual({ action: "delete", cause: "1 records deleted" });
  });
});

describe("custom object records", () => {
  it("creates, reads, updates and deletes a record with links, audited", async () => {
    const t = await setup();
    await t.define();
    const created = await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: {
        nom: "Contrat Martin",
        montant: 1200.5,
        echeance: "2026-12-31",
        etat: "ouvert",
        contact: t.contactId,
      },
    });
    expect(created.statusCode).toBe(201);
    const rec = created.json();
    expect(rec).toMatchObject({
      title: "Contrat Martin",
      data: { montant: 1200.5, contact: t.contactId, societe: null },
    });
    const patched = await t.call(
      t.a,
      "PATCH",
      `/api/objects/contrat/records/${rec.id}`,
      { data: { etat: "clos", contact: null } },
    );
    expect(patched.json().data).toMatchObject({
      etat: "clos",
      contact: null,
      nom: "Contrat Martin",
    });
    const byLink = await t.call(
      t.a,
      "GET",
      `/api/objects/contrat/records?field=contact&target_id=${t.contactId}`,
    );
    expect(byLink.json().total).toBe(0);
    expect(
      (await t.call(t.a, "DELETE", `/api/objects/contrat/records/${rec.id}`))
        .statusCode,
    ).toBe(200);
    const actions = t.db
      .prepare(
        "select action from audit_log where entity = 'custom:contrat' order by id",
      )
      .all();
    expect(actions).toEqual([
      { action: "create" },
      { action: "update" },
      { action: "delete" },
    ]);
  });

  it("validates values and link targets", async () => {
    const t = await setup();
    await t.define();
    const post = (data: Record<string, unknown>) =>
      t.call(t.a, "POST", "/api/objects/contrat/records", { data });
    expect((await post({})).statusCode).toBe(422);
    expect((await post({ nom: "x", montant: "12" })).statusCode).toBe(422);
    expect((await post({ nom: "x", echeance: "2026-02-30" })).statusCode).toBe(
      422,
    );
    expect((await post({ nom: "x", etat: "autre" })).statusCode).toBe(422);
    expect((await post({ nom: "x", contact: 9999 })).statusCode).toBe(422);
    expect((await post({ nom: "x", inconnu: 1 })).statusCode).toBe(422);
  });

  it("lists records linked to a target and drops the link when the target is deleted", async () => {
    const t = await setup();
    await t.define();
    await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: { nom: "Contrat Martin", contact: t.contactId },
    });
    const linked = await t.call(
      t.b,
      "GET",
      `/api/objects/contrat/records?field=contact&target_id=${t.contactId}`,
    );
    expect(linked.json().total).toBe(1);
    t.db.prepare("delete from contact_refs where id = ?").run(t.contactId);
    const after = await t.call(t.b, "GET", "/api/objects/contrat/records");
    expect(after.json().items[0].data.contact).toBeNull();
  });

  it("keeps ownership: a user owns what they create and cannot hand it to another user", async () => {
    const t = await setup();
    await t.define();
    const mine = await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: { nom: "Contrat Martin" },
    });
    const owner = (
      t.db.prepare("select id from users where email = ?").get(t.a.email) as {
        id: number;
      }
    ).id;
    expect(mine.json().owner_id).toBe(owner);
    const rootId = (
      t.db.prepare("select id from users where role = 'super-admin'").get() as {
        id: number;
      }
    ).id;
    const steal = await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: { nom: "Autre" },
      owner_id: rootId,
    });
    expect(steal.statusCode).toBe(403);
    const given = await t.call(t.root, "POST", "/api/objects/contrat/records", {
      data: { nom: "Autre" },
      owner_id: owner,
    });
    expect(given.json().owner_id).toBe(owner);
  });
});

describe("custom records in global search", () => {
  it("finds a record by title or value, accent-insensitively, and survives a rebuild", async () => {
    const t = await setup();
    await t.define();
    await t.call(t.a, "POST", "/api/objects/contrat/records", {
      data: { nom: "Contrat Hélène", montant: 4242 },
    });
    const hit = (q: string) => globalSearch(t.db, q).map((r) => r.title);
    expect(hit("helene")).toEqual(["Contrat Hélène"]);
    expect(hit("4242")).toEqual(["Contrat Hélène"]);
    const before = globalSearch(t.db, "helene")[0]!;
    expect(before).toMatchObject({
      resource: "custom_records",
      subtitle: "Contrat",
      object_key: "contrat",
    });
    t.db.exec("delete from search_fts");
    rebuildSearchIndex(t.db);
    expect(hit("helene")).toEqual(["Contrat Hélène"]);
    const api = await t.call(t.a, "GET", "/api/search?q=helene");
    expect(api.json()).toHaveLength(1);
  });
});
