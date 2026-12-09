import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { mailScope, type MailRow } from "../src/mail/index/mailScope.ts";
import { makeBareApp } from "./helpers.ts";

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 100_000, authFailuresPerMinute: 100_000 },
  );
  current = { app, db };
  const user = (n: string) => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
        )
        .run(`acc-${n}`, email).lastInsertRowid,
    );
    const token = app.sessions.create({ subject: `acc-${n}`, email });
    return {
      id,
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "sec-fetch-site": "same-origin",
      } as Record<string, string>,
    };
  };
  const a = user("a");
  const b = user("b");
  let n = 0;
  const contact = (...emails: string[]) => {
    n += 1;
    const json = JSON.stringify(emails.map((email) => ({ email })));
    const id = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, email_jsonb) values (?, 'C', ?)",
        )
        .run(`s${n}`, json).lastInsertRowid,
    );
    rebuildAddresses(db, id, json);
    return id;
  };
  await app.ready();
  const get = (who: { headers: Record<string, string> }, url: string) =>
    app.inject({ method: "GET", url, headers: who.headers });
  return { app, db, a, b, contact, get };
}

const mail = (
  id: string,
  at: number,
  addresses: string[],
  extra: Partial<MailRow> = {},
): MailRow => ({
  emailId: id,
  threadId: `t-${id}`,
  receivedAt: at,
  direction: "in",
  mailboxRole: "inbox",
  subject: `subject ${id}`,
  hasAttachment: false,
  senderVerified: true,
  parties: addresses.map((address, i) => ({
    role: i === 0 ? ("from" as const) : ("to" as const),
    address,
  })),
  ...extra,
});

const PAT = "camille.martin@exemple.fr";
const SAM = "sam@exemple.fr";

type Hub = {
  contacts: { id: number; mailCount: number }[];
  deals: { id: number; name: string }[];
  mailCount: number;
  items: { kind: string; id: string; ts: number; subject?: string }[];
};

describe("company hub", () => {
  it("lists linked contacts and deals with the caller's mail counts and a merged timeline", async () => {
    const { db, a, get, contact } = await setup();
    const company = Number(
      db.prepare("insert into companies (name) values ('Acme')").run()
        .lastInsertRowid,
    );
    const c1 = contact(PAT);
    const c2 = contact(SAM);
    db.prepare("update contact_refs set company_id = ? where id in (?, ?)").run(
      company,
      c1,
      c2,
    );
    const deal = Number(
      db
        .prepare(
          "insert into deals (name, stage, company_id, contact_ids, created_at) values ('Big', 'lead', ?, ?, '1970-01-01T00:00:02.000Z')",
        )
        .run(company, JSON.stringify([c1, c2])).lastInsertRowid,
    );
    mailScope(db).upsertMessages(a.id, [
      mail("m1", 6000, [PAT]),
      mail("m2", 7000, [SAM, PAT]),
    ]);
    const res = await get(a, `/api/companies/${company}/hub`);
    expect(res.statusCode).toBe(200);
    const body = res.json() as Hub;
    expect(body.contacts.map((c) => c.id).sort()).toEqual([c1, c2].sort());
    expect(body.deals.map((d) => d.id)).toEqual([deal]);
    expect(body.mailCount).toBe(2);
    expect(body.contacts.find((c) => c.id === c1)?.mailCount).toBe(2);
    expect(body.items.filter((i) => i.kind === "deal")).toHaveLength(1);
    expect(body.items.filter((i) => i.kind === "mail")).toHaveLength(2);
    const ts = body.items.map((i) => i.ts);
    expect(ts).toEqual([...ts].sort((x, y) => y - x));
  });

  it("never shows another user's mail in counts or in the timeline (D-H3)", async () => {
    const { db, a, b, get, contact } = await setup();
    const company = Number(
      db.prepare("insert into companies (name) values ('Acme')").run()
        .lastInsertRowid,
    );
    const c1 = contact(PAT);
    db.prepare("update contact_refs set company_id = ? where id = ?").run(
      company,
      c1,
    );
    mailScope(db).upsertMessages(a.id, [mail("secret", 6000, [PAT])]);
    const res = await get(b, `/api/companies/${company}/hub`);
    const body = res.json() as Hub;
    expect(body.mailCount).toBe(0);
    expect(body.contacts[0]?.mailCount).toBe(0);
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(body.contacts).toHaveLength(1);
  });

  it("answers 404 for an unknown company and 401 without a session", async () => {
    const { app, a, get } = await setup();
    expect((await get(a, "/api/companies/999/hub")).statusCode).toBe(404);
    const anon = await app.inject({
      method: "GET",
      url: "/api/companies/1/hub",
    });
    expect(anon.statusCode).toBe(401);
  });
});
