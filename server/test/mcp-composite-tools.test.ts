import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import type { OAuthScope } from "../src/oauth/scopes.ts";
import { makeMcpApp } from "./mcp-helpers.ts";

// Acceptance tests of the composite business tools (parcel AI-2): each tool
// has a success path, a permission-denied path and an idempotent retry that
// must not duplicate what it wrote.

let current: Awaited<ReturnType<typeof makeMcpApp>> | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});
const setup = async (role: "write" | "read" = "write") =>
  (current = await makeMcpApp(role));

const addContact = (db: Db, first = "Ada", last = "Lovelace") =>
  Number(
    db
      .prepare(
        "insert into contact_refs (stalwart_id, first_name, last_name) values (?, ?, ?)",
      )
      .run(`s-${first}-${last}`, first, last).lastInsertRowid,
  );

const addCompany = (db: Db, name = "Acme") =>
  Number(
    db.prepare("insert into companies (name) values (?)").run(name)
      .lastInsertRowid,
  );

const addDeal = (
  db: Db,
  name = "Big deal",
  stage = "lead",
  companyId: number | null = null,
) =>
  Number(
    db
      .prepare("insert into deals (name, stage, company_id) values (?, ?, ?)")
      .run(name, stage, companyId).lastInsertRowid,
  );

const count = (db: Db, table: string, where = "") =>
  (
    db.prepare(`select count(*) as n from ${table} ${where}`).get() as {
      n: number;
    }
  ).n;

/** An OAuth access token of a fresh user, minted without the browser flow. */
function mintOAuth(
  app: FastifyInstance,
  db: Db,
  email: string,
  scopes: OAuthScope[],
): string {
  db.prepare(
    "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
  ).run(`acc-${email}`, email);
  const user = db
    .prepare("select id from users where email = ?")
    .get(email) as {
    id: number;
  };
  const clientId = app.oauth.registerClient({
    clientName: "composite-test",
    redirectUris: ["https://client.example/cb"],
  })!.clientId;
  const verifier = "v".repeat(50);
  const code = app.oauth.createGrantWithCode({
    userId: user.id,
    clientId,
    scopes,
    resource: null,
    codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
    redirectUri: "https://client.example/cb",
    actor: "test",
  });
  const set = app.oauth.exchangeCode({
    code,
    clientId,
    redirectUri: "https://client.example/cb",
    codeVerifier: verifier,
  });
  if (typeof set === "string") throw new Error(set);
  return set.accessToken;
}

const LINES = [
  { label: "Conseil", quantity: 2, unit_price_cents: 10000, vat_rate: 20 },
];

describe("log_call", () => {
  it("writes the note and the optional follow-up task", async () => {
    const { db, call } = await setup();
    const contactId = addContact(db);
    const res = await call("log_call", {
      contact_id: contactId,
      text: "Discussed the quote",
      follow_up_date: "2026-12-24T09:00:00Z",
      follow_up_text: "Send the quote",
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data.note.text).toBe("Discussed the quote");
    expect(res.structuredContent.data.task.text).toBe("Send the quote");
    expect(count(db, "contact_notes", `where contact_id = ${contactId}`)).toBe(
      1,
    );
    expect(count(db, "tasks", `where contact_id = ${contactId}`)).toBe(1);
  });

  it("resolves the contact by name", async () => {
    const { db, call } = await setup();
    const contactId = addContact(db);
    const res = await call("log_call", {
      contact_name: "Ada Lovelace",
      text: "Quick sync",
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data.contact_id).toBe(contactId);
    expect(res.structuredContent.data.task).toBeNull();
    expect(count(db, "contact_notes")).toBe(1);
    expect(count(db, "tasks")).toBe(0);
  });

  it("is refused for a read-only token and writes nothing", async () => {
    const { db, call } = await setup("read");
    const contactId = addContact(db);
    const res = await call("log_call", {
      contact_id: contactId,
      text: "Discussed the quote",
      follow_up_date: "2026-12-24T09:00:00Z",
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    expect(count(db, "contact_notes")).toBe(0);
    expect(count(db, "tasks")).toBe(0);
  });

  it("does not duplicate on an idempotent retry", async () => {
    const { db, call } = await setup();
    const contactId = addContact(db);
    const args = {
      contact_id: contactId,
      text: "Discussed the quote",
      follow_up_date: "2026-12-24T09:00:00Z",
      idempotency_key: "call-1",
    };
    const first = await call("log_call", args);
    const second = await call("log_call", args);
    expect(first.isError).toBeUndefined();
    expect(second.isError).toBeUndefined();
    expect(second.structuredContent.data.note.id).toBe(
      first.structuredContent.data.note.id,
    );
    expect(count(db, "contact_notes")).toBe(1);
    expect(count(db, "tasks")).toBe(1);
  });
});

describe("move_deal_stage", () => {
  it("moves the deal and records the reason as a note", async () => {
    const { db, call } = await setup();
    const dealId = addDeal(db);
    const res = await call("move_deal_stage", {
      deal_id: dealId,
      stage: "opportunity",
      reason: "Budget confirmed",
    });
    expect(res.isError).toBeUndefined();
    const deal = db
      .prepare("select stage from deals where id = ?")
      .get(dealId) as {
      stage: string;
    };
    expect(deal.stage).toBe("opportunity");
    const note = db
      .prepare("select text, type from deal_notes where deal_id = ?")
      .get(dealId) as { text: string; type: string };
    expect(note.text).toBe("Budget confirmed");
    expect(note.type).toBe("stage_change");
  });

  it("resolves the deal by name", async () => {
    const { db, call } = await setup();
    const dealId = addDeal(db, "Contrat Martin");
    const res = await call("move_deal_stage", {
      deal_name: "Contrat Martin",
      stage: "won",
      reason: "Signed",
    });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data.deal_id).toBe(dealId);
  });

  it("is refused for a read-only token and changes nothing", async () => {
    const { db, call } = await setup("read");
    const dealId = addDeal(db);
    const res = await call("move_deal_stage", {
      deal_id: dealId,
      stage: "opportunity",
      reason: "Budget confirmed",
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    const deal = db
      .prepare("select stage from deals where id = ?")
      .get(dealId) as {
      stage: string;
    };
    expect(deal.stage).toBe("lead");
    expect(count(db, "deal_notes")).toBe(0);
  });

  it("does not duplicate on an idempotent retry", async () => {
    const { db, call } = await setup();
    const dealId = addDeal(db);
    const args = {
      deal_id: dealId,
      stage: "opportunity",
      reason: "Budget confirmed",
      idempotency_key: "move-1",
    };
    const first = await call("move_deal_stage", args);
    const second = await call("move_deal_stage", args);
    expect(first.isError).toBeUndefined();
    expect(second.isError).toBeUndefined();
    expect(count(db, "deal_notes")).toBe(1);
    const deal = db
      .prepare("select stage from deals where id = ?")
      .get(dealId) as {
      stage: string;
    };
    expect(deal.stage).toBe("opportunity");
  });
});

describe("log_note", () => {
  it("writes a note on a contact, a company and a deal", async () => {
    const { db, call } = await setup();
    const contactId = addContact(db);
    const companyId = addCompany(db);
    const dealId = addDeal(db);
    for (const [target, id, table, column] of [
      ["contact", contactId, "contact_notes", "contact_id"],
      ["company", companyId, "company_notes", "company_id"],
      ["deal", dealId, "deal_notes", "deal_id"],
    ] as const) {
      const res = await call("log_note", {
        target,
        target_id: id,
        text: `Note on the ${target}`,
      });
      expect(res.isError, target).toBeUndefined();
      expect(count(db, table, `where ${column} = ${id}`), target).toBe(1);
    }
  });

  it("resolves the target by name and refuses an ambiguous name", async () => {
    const { db, call } = await setup();
    const companyId = addCompany(db, "Globex");
    const ok = await call("log_note", {
      target: "company",
      target_name: "Globex",
      text: "Met at the fair",
    });
    expect(ok.isError).toBeUndefined();
    expect(count(db, "company_notes", `where company_id = ${companyId}`)).toBe(
      1,
    );
    addCompany(db, "Globex");
    const ambiguous = await call("log_note", {
      target: "company",
      target_name: "Globex",
      text: "Again",
    });
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.content[0].text).toMatch(/Several companies match/);
    expect(count(db, "company_notes")).toBe(1);
  });

  it("is refused for a read-only token and writes nothing", async () => {
    const { db, call } = await setup("read");
    const contactId = addContact(db);
    const res = await call("log_note", {
      target: "contact",
      target_id: contactId,
      text: "Note",
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    expect(count(db, "contact_notes")).toBe(0);
  });

  it("does not duplicate on an idempotent retry", async () => {
    const { db, call } = await setup();
    const companyId = addCompany(db);
    const args = {
      target: "company",
      target_id: companyId,
      text: "Met at the fair",
      idempotency_key: "note-1",
    };
    const first = await call("log_note", args);
    const second = await call("log_note", args);
    expect(first.isError).toBeUndefined();
    expect(second.isError).toBeUndefined();
    expect(count(db, "company_notes")).toBe(1);
  });
});

describe("quote_draft", () => {
  it("creates a draft quote with lines on a deal", async () => {
    const { app, db, call } = await setup();
    const dealId = addDeal(db);
    const token = mintOAuth(app, db, "quote@example.test", ["deals:write"]);
    const res = await call(
      "quote_draft",
      { deal_id: dealId, issued_on: "2026-03-01", lines: LINES },
      token,
    );
    expect(res.isError).toBeUndefined();
    const quote = res.structuredContent.data;
    expect(quote.status).toBe("draft");
    expect(quote.dealId).toBe(dealId);
    expect(quote.totals.totalHtCents).toBe(20000);
    expect(count(db, "quotes")).toBe(1);
    expect(count(db, "quote_lines")).toBe(1);
  });

  it("creates the quote on the single open deal of a company", async () => {
    const { app, db, call } = await setup();
    const companyId = addCompany(db);
    const dealId = addDeal(db, "Big deal", "lead", companyId);
    const token = mintOAuth(app, db, "quote2@example.test", [
      "deals:write",
      "companies:read",
    ]);
    const res = await call(
      "quote_draft",
      { company_id: companyId, issued_on: "2026-03-01", lines: LINES },
      token,
    );
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent.data.dealId).toBe(dealId);
  });

  it("is refused without the deals write scope and writes nothing", async () => {
    const { app, db, call } = await setup();
    const dealId = addDeal(db);
    const token = mintOAuth(app, db, "quote3@example.test", ["contacts:write"]);
    const res = await call(
      "quote_draft",
      { deal_id: dealId, issued_on: "2026-03-01", lines: LINES },
      token,
    );
    expect(res.isError).toBe(true);
    expect(res.structuredContent.status).toBe(403);
    expect(count(db, "quotes")).toBe(0);
    expect(count(db, "quote_lines")).toBe(0);
  });

  it("does not duplicate on an idempotent retry", async () => {
    const { app, db, call } = await setup();
    const dealId = addDeal(db);
    const token = mintOAuth(app, db, "quote4@example.test", ["deals:write"]);
    const args = {
      deal_id: dealId,
      issued_on: "2026-03-01",
      lines: LINES,
      idempotency_key: "quote-1",
    };
    const first = await call("quote_draft", args, token);
    const second = await call("quote_draft", args, token);
    expect(first.isError).toBeUndefined();
    expect(second.isError).toBeUndefined();
    expect(second.structuredContent.data.id).toBe(
      first.structuredContent.data.id,
    );
    expect(count(db, "quotes")).toBe(1);
    expect(count(db, "quote_lines")).toBe(1);
  });
});
