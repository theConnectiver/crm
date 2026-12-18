import { afterEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { makeContactsApp, SHARED_BOOK } from "./contacts-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
const setup = async (options: Parameters<typeof makeContactsApp>[0] = {}) =>
  (ctx = await makeContactsApp(options));

const auditRows = (c: NonNullable<typeof ctx>) =>
  c.db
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

const givenName = (card: unknown) =>
  (
    card as { name: { components: { kind: string; value: string }[] } }
  ).name.components.find((c) => c.kind === "given")?.value;

describe("contact create (write-through)", () => {
  it("creates the card in the shared book first, then stores its id in the mirror", async () => {
    const { app, a, server, db } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: {
        first_name: "Ada",
        last_name: "Lovelace",
        email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
        phone_jsonb: [{ number: "+33102030405", type: "Home" }],
        status: "hot",
      },
    });
    expect(res.statusCode).toBe(201);
    const row = res.json();
    const card = server.card(row.stalwart_id)!;
    expect(card).toBeDefined();
    expect(card.addressBookIds).toEqual({ [SHARED_BOOK]: true });
    expect(givenName(card)).toBe("Ada");
    expect(row).toMatchObject({
      first_name: "Ada",
      last_name: "Lovelace",
      address_book_id: SHARED_BOOK,
      status: "hot",
      email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
      phone_jsonb: [{ number: "+33102030405", type: "Home" }],
    });
    const owner = db
      .prepare("select id from users where email = ?")
      .get(a.email) as { id: number };
    expect(row.owner_id).toBe(owner.id);
    expect(auditRows(ctx!).map((r) => `${r.action}:${r.entity}`)).toContain(
      "create:contacts",
    );
  });

  it("dates a new contact now with no last activity, and keeps the dates the caller gives", async () => {
    const { app, a } = await setup();
    const before = Date.now();
    const bare = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Ada" },
    });
    expect(bare.statusCode).toBe(201);
    const { first_seen, last_seen } = bare.json();
    expect(Date.parse(first_seen)).toBeGreaterThanOrEqual(before - 1000);
    expect(last_seen).toBeNull();

    const dated = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Bob", first_seen: "2020-01-02T00:00:00.000Z" },
    });
    expect(dated.json().first_seen).toBe("2020-01-02T00:00:00.000Z");
  });

  it("leaves the mirror untouched and answers a typed error when Stalwart refuses the card", async () => {
    const { app, a, server, db } = await setup();
    server.limitCreates(0);
    const res = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Ada", last_name: "Lovelace" },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ statusCode: 422 });
    expect(db.prepare("select count(*) as n from contact_refs").get()).toEqual({
      n: 0,
    });
    expect(auditRows(ctx!)).toEqual([]);
  });

  it("answers 503 and writes nothing while the shared book is not ready", async () => {
    const { app, a, server, db } = await setup();
    db.prepare("update shared_book set migrated_at = null").run();
    const res = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Ada" },
    });
    expect(res.statusCode).toBe(503);
    expect(server.count()).toBe(0);
  });

  it("refuses a contact with no name and no e-mail, and unknown fields", async () => {
    const { app, a, server } = await setup();
    const empty = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { title: "CTO" },
    });
    expect(empty.statusCode).toBe(400);
    const unknown = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: a.headers,
      payload: { first_name: "Ada", stalwart_id: "x" },
    });
    expect(unknown.statusCode).toBe(400);
    expect(server.count()).toBe(0);
  });

  it("refuses card details from an API token: it has no actor to act as", async () => {
    const { app, tokenHeaders, server } = await setup();
    const res = await app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: tokenHeaders,
      payload: { first_name: "Ada" },
    });
    expect(res.statusCode).toBe(403);
    expect(server.apiCalls("ContactCard/set")).toHaveLength(0);
  });
});

describe("contact update (write-through)", () => {
  it("sends the change to Stalwart, then shows it in the mirror", async () => {
    const { app, a, server, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    const res = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: a.headers,
      payload: {
        first_name: "Augusta",
        email_jsonb: [
          { email: "ada@x.example", type: "Other" },
          { email: "augusta@x.example", type: "Work" },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(givenName(server.card(stalwartId))).toBe("Augusta");
    expect(res.json()).toMatchObject({
      first_name: "Augusta",
      last_name: "Lovelace",
    });
    expect(res.json().email_jsonb).toHaveLength(2);
    const audit = auditRows(ctx!);
    expect(audit.at(-1)).toMatchObject({
      action: "update",
      entity: "contacts",
    });
  });

  it("keeps CRM-only fields local: no call reaches Stalwart", async () => {
    const { app, a, server, seedContact } = await setup();
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    const res = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: a.headers,
      payload: { status: "cold", has_newsletter: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: "cold", has_newsletter: 1 });
    expect(server.apiCalls()).toHaveLength(0);
  });

  it("takes has_newsletter as 0 or 1 and refuses a boolean (the client sends the integer)", async () => {
    const { app, a, seedContact } = await setup();
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    const send = (has_newsletter: unknown) =>
      app.inject({
        method: "PATCH",
        url: `/api/contacts/${id}`,
        headers: a.headers,
        payload: { has_newsletter },
      });

    expect((await send(1)).statusCode).toBe(200);
    expect((await send(0)).json()).toMatchObject({ has_newsletter: 0 });
    const refused = await send(true);
    expect(refused.statusCode).toBe(400);
    expect(refused.json().message).toMatch(/^has_newsletter: /);
  });

  it("mixes both: the card changes on Stalwart, the CRM field locally", async () => {
    const { app, a, server, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    const res = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: a.headers,
      payload: { last_name: "King", status: "warm" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ last_name: "King", status: "warm" });
    expect(JSON.stringify(server.card(stalwartId))).toContain("King");
  });

  it("leaves the mirror unchanged when Stalwart cannot be reached", async () => {
    const { app, a, server, db, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    server.failNext(...Array.from({ length: 12 }, () => ({ status: 503 })));
    const res = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: a.headers,
      payload: { first_name: "Augusta" },
    });
    expect(res.statusCode).toBe(502);
    expect(
      (
        db
          .prepare("select first_name from contact_refs where id = ?")
          .get(id) as {
          first_name: string;
        }
      ).first_name,
    ).toBe("Ada");
    expect(givenName(server.card(stalwartId))).toBe("Ada");
    expect(auditRows(ctx!)).toEqual([]);
  });

  it("writes the company as the card's organization so the sync cannot undo it", async () => {
    const { app, a, server, db, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    const company = Number(
      db
        .prepare("insert into companies (name) values ('Analytical Engines')")
        .run().lastInsertRowid,
    );
    const res = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: a.headers,
      payload: { company_id: company },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().company_id).toBe(company);
    expect(JSON.stringify(server.card(stalwartId))).toContain(
      "Analytical Engines",
    );
  });

  it("answers 404 for a contact that does not exist, and 403 to a token for card details", async () => {
    const { app, a, tokenHeaders, server, seedContact } = await setup();
    const missing = await app.inject({
      method: "PATCH",
      url: "/api/contacts/999",
      headers: a.headers,
      payload: { first_name: "x" },
    });
    expect(missing.statusCode).toBe(404);
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    const token = await app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: tokenHeaders,
      payload: { first_name: "x" },
    });
    expect(token.statusCode).toBe(403);
    expect(server.apiCalls("ContactCard/set")).toHaveLength(0);
  });
});

describe("contact delete (audited)", () => {
  it("writes the audit entry with the snapshot before the destroy call, then drops the mirror row", async () => {
    const calls: { method: string; auditRows: number; destroy: boolean }[] = [];
    const held: { db?: NonNullable<typeof ctx>["db"] } = {};
    const { app, a, server, seedContact } = await setup({
      onMethod: (method, args) => {
        if (method === "ContactCard/set" && args.destroy) {
          calls.push({
            method,
            destroy: true,
            auditRows: (
              held
                .db!.prepare(
                  "select count(*) as n from audit_log where entity = 'contacts' and action = 'delete'",
                )
                .get() as { n: number }
            ).n,
          });
        }
      },
    });
    const db = (held.db = ctx!.db);
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    db.prepare(
      "insert into contact_notes (contact_id, text) values (?, 'met at the fair')",
    ).run(id);
    const res = await app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(200);
    expect(calls).toEqual([
      { method: "ContactCard/set", destroy: true, auditRows: 1 },
    ]);
    expect(server.card(stalwartId)).toBeUndefined();
    expect(db.prepare("select count(*) as n from contact_refs").get()).toEqual({
      n: 0,
    });
    expect(db.prepare("select count(*) as n from contact_notes").get()).toEqual(
      { n: 0 },
    );
    const entry = auditRows(ctx!).find(
      (r) => r.entity === "contacts" && r.action === "delete",
    )!;
    expect(JSON.parse(entry.before_json!)).toMatchObject({
      stalwart_id: stalwartId,
      first_name: "Ada",
      notes: [{ text: "met at the fair" }],
    });
  });

  it("issues no destroy when the audit entry cannot be written", async () => {
    const { app, a, server, db, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    db.exec(
      `create trigger audit_down before insert on audit_log
       when new.entity = 'contacts' and new.action = 'delete'
       begin select raise(abort, 'audit unavailable'); end`,
    );
    const res = await app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(500);
    expect(
      server
        .apiCalls("ContactCard/set")
        .filter((r) => JSON.stringify(r.body).includes('"destroy"')),
    ).toHaveLength(0);
    expect(server.card(stalwartId)).toBeDefined();
    expect(db.prepare("select count(*) as n from contact_refs").get()).toEqual({
      n: 1,
    });
  });

  it("keeps the mirror row and records the failure when Stalwart cannot destroy", async () => {
    const { app, a, server, db, seedContact } = await setup();
    const { id, stalwartId } = seedContact("Ada", "Lovelace", "ada@x.example");
    server.failNext(...Array.from({ length: 12 }, () => ({ status: 503 })));
    const res = await app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: a.headers,
    });
    expect(res.statusCode).toBe(502);
    expect(server.card(stalwartId)).toBeDefined();
    expect(db.prepare("select count(*) as n from contact_refs").get()).toEqual({
      n: 1,
    });
    expect(auditRows(ctx!).map((r) => r.cause)).toContain("delete-failed");
  });

  it("answers 404 for an unknown contact and holds a token's delete, with no audit entry", async () => {
    const { app, a, tokenHeaders, seedContact } = await setup();
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/contacts/999",
          headers: a.headers,
        })
      ).statusCode,
    ).toBe(404);
    const { id } = seedContact("Ada", "Lovelace", "ada@x.example");
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/contacts/${id}`,
          headers: tokenHeaders,
        })
      ).statusCode,
    ).toBe(202); // held for approval: nothing is deleted or audited yet
    expect(auditRows(ctx!)).toEqual([]);
  });
});

describe("contact card fields: URL schemes", () => {
  const create = (c: NonNullable<typeof ctx>, extra: Record<string, unknown>) =>
    c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: c.a.headers,
      payload: { first_name: "Ada", ...extra },
    });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["http:", "http://www.linkedin.com/in/ada"],
    ["a foreign host", "https://evil.example/in/ada"],
    ["a look-alike host", "https://notlinkedin.com/in/ada"],
  ])("refuses a linkedin_url with %s", async (_label, url) => {
    const c = await setup();
    expect((await create(c, { linkedin_url: url })).statusCode).toBe(400);
    expect(c.server.count()).toBe(0);
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["http:", "http://x.example/a.png"],
    ["data:text/html", "data:text/html;base64,PHNjcmlwdD4="],
  ])("refuses an avatar with %s", async (_label, src) => {
    const c = await setup();
    expect((await create(c, { avatar: { src } })).statusCode).toBe(400);
    expect(c.server.count()).toBe(0);
  });

  it("accepts linkedin.com and subdomains, https avatars and image data URLs", async () => {
    const c = await setup();
    for (const extra of [
      { linkedin_url: "https://linkedin.com/in/ada" },
      { linkedin_url: "https://fr.linkedin.com/in/ada" },
      { avatar: { src: "https://x.example/a.png" } },
      { avatar: { src: "data:image/png;base64,AAAA" } },
    ]) {
      expect((await create(c, extra)).statusCode).toBe(201);
    }
  });

  it("clears linkedin_url with null", async () => {
    const c = await setup();
    const { id } = c.seedContact("Ada", "Lovelace", "ada@x.example");
    const res = await c.app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: c.a.headers,
      payload: { linkedin_url: null },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe("contact writes: session and key checks", () => {
  it("refuses a session whose account has no users row", async () => {
    const c = await setup();
    const cookie = `${SESSION_COOKIE}=${c.app.sessions.create({ subject: "acc-ghost", email: "ghost@example.test" })}`;
    const res = await c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: { ...c.a.headers, cookie },
      payload: { first_name: "Ada" },
    });
    // The global guard refuses it before the route runs (A3 follow-up).
    expect(res.statusCode).toBe(401);
    expect(c.server.count()).toBe(0);
  });

  // Disabled-session case skipped: users.disabled_at does not exist on dev
  // until AD3 is merged.

  it("answers 503 key_refused on a Stalwart 401, then makes no further call", async () => {
    const c = await setup();
    c.server.failNext({ status: 401 });
    const send = () =>
      c.app.inject({
        method: "POST",
        url: "/api/contacts",
        headers: c.a.headers,
        payload: { first_name: "Ada" },
      });
    const first = await send();
    expect(first.statusCode).toBe(503);
    expect(first.json()).toMatchObject({
      message: expect.stringContaining("key_refused"),
    });
    const before = c.server.requests.length;
    const second = await send();
    expect(second.statusCode).toBe(503);
    expect(c.server.requests.length).toBe(before);
  });

  it("answers 403 to a token before validating the body", async () => {
    const c = await setup();
    const res = await c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: c.tokenHeaders,
      payload: { title: "no name" },
    });
    expect(res.statusCode).toBe(403);
  });
});
