import { afterEach, describe, expect, it } from "vitest";
import { DRY_RUN_HEADER } from "../src/records/dryRun.ts";
import type { Db } from "../src/db/open.ts";
import { makeMcpApp } from "./mcp-helpers.ts";

let current: Awaited<ReturnType<typeof makeMcpApp>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});
const setup = async (role: "write" | "read" = "write") =>
  (current = await makeMcpApp(role));

const count = (db: Db, table: string): number =>
  (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;

describe("MCP dry-run on the record write tools", () => {
  it("previews a create and commits nothing", async () => {
    const { db, call } = await setup();
    const companiesBefore = count(db, "companies");
    const auditsBefore = count(db, "audit_log");
    const res = await call("companies_create", {
      body: { name: "DryCo", city: "Paris" },
      dryRun: true,
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.status).toBe(200);
    expect(res.content[0].text).toMatch(/^DRY RUN/);
    const data = res.structuredContent.data;
    expect(data.dryRun).toBe(true);
    expect(data.before).toBeNull();
    expect(data.after.name).toBe("DryCo");
    expect(data.after.city).toBe("Paris");
    expect(typeof data.after.id).toBe("number");
    // Nothing was committed: no row, no audit entry.
    expect(count(db, "companies")).toBe(companiesBefore);
    expect(count(db, "audit_log")).toBe(auditsBefore);
    expect(
      db.prepare("select 1 from companies where name = 'DryCo'").get(),
    ).toBeUndefined();
  });

  it("previews an update and leaves the row unchanged", async () => {
    const { db, call } = await setup();
    const created = await call("companies_create", {
      body: { name: "Acme", city: "Paris" },
    });
    const id = created.structuredContent.data.id;
    const auditsBefore = count(db, "audit_log");
    const res = await call("companies_update", {
      id,
      body: { city: "Lyon" },
      dryRun: true,
    });
    expect(res.isError).toBeUndefined();
    const data = res.structuredContent.data;
    expect(data.dryRun).toBe(true);
    expect(data.before.id).toBe(id);
    expect(data.before.city).toBe("Paris");
    expect(data.after.city).toBe("Lyon");
    expect(data.after.name).toBe("Acme");
    const row = db
      .prepare("select city from companies where id = ?")
      .get(id) as { city: string };
    expect(row.city).toBe("Paris");
    expect(count(db, "audit_log")).toBe(auditsBefore);
  });

  it("previews a delete without creating an approval, and still holds the real one", async () => {
    const { db, call } = await setup();
    const created = await call("companies_create", { body: { name: "Acme" } });
    const id = created.structuredContent.data.id;
    const pendingBefore = count(db, "pending_actions");
    const auditsBefore = count(db, "audit_log");
    const res = await call("companies_delete", { id, dryRun: true });
    expect(res.isError).toBeUndefined();
    // Not 202: a dry run is never held for approval.
    expect(res.structuredContent.status).toBe(200);
    expect(res.structuredContent.pendingApproval).toBeUndefined();
    const data = res.structuredContent.data;
    expect(data.dryRun).toBe(true);
    expect(data.before.id).toBe(id);
    expect(data.before.name).toBe("Acme");
    expect(data.after).toBeNull();
    expect(count(db, "pending_actions")).toBe(pendingBefore);
    expect(count(db, "audit_log")).toBe(auditsBefore);
    const still = await call("companies_get", { id });
    expect(still.structuredContent.data.name).toBe("Acme");
    // Without dryRun the same delete is held for the user's approval, as before.
    const real = await call("companies_delete", { id });
    expect(real.structuredContent.status).toBe(202);
    expect(real.structuredContent.pendingApproval).toBe(true);
    expect(count(db, "pending_actions")).toBe(pendingBefore + 1);
  });

  it("surfaces validation errors and commits nothing", async () => {
    const { db, call } = await setup();
    const companiesBefore = count(db, "companies");
    const wrongType = await call("companies_create", {
      body: { name: 42 },
      dryRun: true,
    });
    expect(wrongType.isError).toBe(true);
    expect(wrongType.structuredContent.status).toBe(400);
    const unknownColumn = await call("companies_create", {
      body: { nope: 1 },
      dryRun: true,
    });
    expect(unknownColumn.isError).toBe(true);
    expect(unknownColumn.structuredContent.status).toBe(400);
    const missingRequired = await call("companies_create", {
      body: {},
      dryRun: true,
    });
    expect(missingRequired.isError).toBe(true);
    expect(missingRequired.structuredContent.status).toBe(400);
    const created = await call("companies_create", { body: { name: "Acme" } });
    const noField = await call("companies_update", {
      id: created.structuredContent.data.id,
      body: {},
      dryRun: true,
    });
    expect(noField.isError).toBe(true);
    expect(noField.structuredContent.status).toBe(400);
    expect(count(db, "companies")).toBe(companiesBefore + 1);
  });

  it("surfaces permission errors", async () => {
    const { call } = await setup("read");
    const create = await call("companies_create", {
      body: { name: "Nope" },
      dryRun: true,
    });
    expect(create.isError).toBe(true);
    expect(create.structuredContent.status).toBe(403);
    expect(create.content[0].text).toMatch(/read-only/);
    const del = await call("companies_delete", { id: 1, dryRun: true });
    expect(del.isError).toBe(true);
    expect(del.structuredContent.status).toBe(403);
  });

  it("runs the contact write-through permission check without touching Stalwart", async () => {
    const { db, call } = await setup();
    const contactsBefore = count(db, "contact_refs");
    // An API key has no Actor: the real create answers 403, the dry run too.
    const res = await call("contacts_create", {
      body: { first_name: "Ada" },
      dryRun: true,
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    expect(res.content[0].text).toMatch(/signed-in session/);
    const real = await call("contacts_create", {
      body: { first_name: "Ada" },
    });
    expect(real.structuredContent.status).toBe(403);
    expect(count(db, "contact_refs")).toBe(contactsBefore);
  });

  it("previews a CRM-only contact update exactly", async () => {
    const { db, call } = await setup();
    db.prepare(
      "insert into contact_refs (stalwart_id, first_name, last_name, status) values ('s1','Ada','Lovelace','cold')",
    ).run();
    const { id } = db
      .prepare("select id from contact_refs where stalwart_id = 's1'")
      .get() as { id: number };
    const auditsBefore = count(db, "audit_log");
    const res = await call("contacts_update", {
      id,
      body: { status: "hot" },
      dryRun: true,
    });
    expect(res.isError).toBeUndefined();
    const data = res.structuredContent.data;
    expect(data.dryRun).toBe(true);
    expect(data.before.status).toBe("cold");
    expect(data.after.status).toBe("hot");
    const row = db
      .prepare("select status from contact_refs where id = ?")
      .get(id) as { status: string };
    expect(row.status).toBe("cold");
    expect(count(db, "audit_log")).toBe(auditsBefore);
  });

  it("refuses dryRun on tools that do not support it, so no mail is sent", async () => {
    const { call } = await setup();
    const list = await call("companies_list", { dryRun: true });
    expect(list.isError).toBe(true);
    expect(list.content[0].text).toMatch(/Unknown argument.*dryRun/);
    const mail = await call("mail_send", { dryRun: true });
    expect(mail.isError).toBe(true);
    expect(mail.content[0].text).toMatch(/Unknown argument.*dryRun/);
    const notBoolean = await call("companies_create", {
      body: { name: "X" },
      dryRun: "yes",
    });
    expect(notBoolean.isError).toBe(true);
    expect(notBoolean.content[0].text).toMatch(/dryRun must be a boolean/);
  });

  it("writes for real when dryRun is false or absent", async () => {
    const { db, call } = await setup();
    const before = count(db, "companies");
    const res = await call("companies_create", {
      body: { name: "RealCo" },
      dryRun: false,
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.status).toBe(201);
    expect(count(db, "companies")).toBe(before + 1);
  });

  it("honors the header on the records routes and scopes the gate bypass to it", async () => {
    const { app, db, token, call } = await setup();
    const created = await call("companies_create", { body: { name: "Acme" } });
    const id = created.structuredContent.data.id;
    const headers = { authorization: `Bearer ${token}` };
    const preview = await app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers: { ...headers, [DRY_RUN_HEADER]: "1" },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().dryRun).toBe(true);
    expect(preview.json().before.id).toBe(id);
    expect(count(db, "pending_actions")).toBe(0);
    expect(
      db.prepare("select 1 from companies where id = ?").get(id),
    ).toBeDefined();
    // The same delete without the header is still held for approval.
    const held = await app.inject({
      method: "DELETE",
      url: `/api/companies/${id}`,
      headers,
    });
    expect(held.statusCode).toBe(202);
    expect(count(db, "pending_actions")).toBe(1);
  });
});
