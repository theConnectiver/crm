import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import { eventScope } from "../src/calendar/eventIndex.ts";
import { rebuildAddresses } from "../src/contacts/addresses.ts";
import type { Db } from "../src/db/open.ts";
import { makeBareApp } from "./helpers.ts";

// OWN-2: every user reads its own users row whatever its role grants, and an
// owner's e-mail (summaries, contact timeline) follows the users read scope.

let current: { app: FastifyInstance; db: Db } | undefined;
afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  current = undefined;
});

const CONTENT = { read: "all", write: "all", delete: "all" };

async function setup() {
  const { app, db } = await makeBareApp(
    {},
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    { shippedDefaultRole: true },
  );
  current = { app, db };
  const addUser = (n: string, role: "user" | "super-admin") => {
    const email = `${n}@example.test`;
    const id = Number(
      db
        .prepare(
          "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, ?, 0)",
        )
        .run(`acc-${n}`, email, role).lastInsertRowid,
    );
    return {
      id,
      email,
      headers: {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
        origin: "http://localhost:80",
        "sec-fetch-site": "same-origin",
      },
    };
  };
  const root = addUser("root", "super-admin");
  const member = addUser("member", "user");
  const other = addUser("other", "user");
  await app.ready();
  // `member` keeps the default role: no `users` key at all.
  const roleId = Number(
    db
      .prepare(
        "insert into roles (name, permissions, created_at) values ('content', ?, 0)",
      )
      .run(
        JSON.stringify({
          contacts: CONTENT,
          contact_notes: CONTENT,
          companies: CONTENT,
          users: { read: "own" },
        }),
      ).lastInsertRowid,
  );
  db.prepare("update users set role_id = ? where id = ?").run(roleId, other.id);
  return { app, db, root, member, other };
}

type Persona = { id: number; email: string; headers: object };
const get = (app: FastifyInstance, who: Persona, url: string) =>
  app.inject({ url, headers: who.headers as never });

describe("a user always reads its own users row", () => {
  it("lists exactly its own row for a role with no users grant", async () => {
    const { app, member } = await setup();
    const res = await get(app, member, "/api/users");
    expect(res.statusCode).toBe(200);
    expect((res.json() as { id: number }[]).map((r) => r.id)).toEqual([
      member.id,
    ]);
  });

  it("reads its own row by id and gets 404 for another user's", async () => {
    const { app, member, other } = await setup();
    expect((await get(app, member, `/api/users/${member.id}`)).statusCode).toBe(
      200,
    );
    expect((await get(app, member, `/api/users/${other.id}`)).statusCode).toBe(
      404,
    );
  });
});

describe("owner_email follows the users read scope", () => {
  it("hides others' e-mails in summaries, keeps the caller's own, superadmin sees all", async () => {
    const { app, db, root, other, member } = await setup();
    db.prepare(
      "insert into companies (name, owner_id) values ('Mine', ?), ('Theirs', ?)",
    ).run(other.id, member.id);
    const emails = async (who: Persona) =>
      Object.fromEntries(
        (
          (await get(app, who, "/api/companies_summary")).json() as {
            name: string;
            owner_email: string | null;
          }[]
        ).map((r) => [r.name, r.owner_email]),
      );
    expect(await emails(other)).toEqual({ Mine: other.email, Theirs: null });
    expect(await emails(root)).toEqual({
      Mine: other.email,
      Theirs: member.email,
    });
  });

  it("hides others' e-mails on one summary row (get-one)", async () => {
    const { app, db, other, member } = await setup();
    const id = Number(
      db
        .prepare("insert into companies (name, owner_id) values ('T', ?)")
        .run(member.id).lastInsertRowid,
    );
    const res = await get(app, other, `/api/companies_summary/${id}`);
    expect((res.json() as { owner_email: unknown }).owner_email).toBeNull();
  });

  it("hides others' e-mails in the contact timeline", async () => {
    const { app, db, other, member } = await setup();
    const contact = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name) values ('s1', 'C')",
        )
        .run().lastInsertRowid,
    );
    db.prepare(
      "insert into contact_notes (contact_id, text, date, owner_id) values (?, 'mine', '1970-01-01T00:00:02.000Z', ?), (?, 'theirs', '1970-01-01T00:00:01.000Z', ?)",
    ).run(contact, other.id, contact, member.id);
    const res = await get(
      app,
      other,
      `/api/contacts/${contact}/timeline?kinds=note`,
    );
    const items = (
      res.json() as { items: { text: string; ownerEmail: unknown }[] }
    ).items;
    expect(
      Object.fromEntries(items.map((i) => [i.text, i.ownerEmail])),
    ).toEqual({ mine: other.email, theirs: null });
  });
});

describe("contact timeline event owner e-mail follows the users read scope", () => {
  it("gives null for another user's event, the own e-mail for its own, superadmin sees both", async () => {
    const { app, db, root, member, other } = await setup();
    const json = JSON.stringify([{ email: "pat@example.test" }]);
    const contactId = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, email_jsonb) values ('s1', 'C', ?)",
        )
        .run(json).lastInsertRowid,
    );
    rebuildAddresses(db, contactId, json);
    const event = (uid: string, start: number) => ({
      uid,
      jmapId: null,
      start,
      end: start + 100,
      title: uid,
      organizer: "o@example.test",
      attendees: ["pat@example.test"],
    });
    eventScope(db).upsertEvents(member.id, [event("theirs", 1000)]);
    eventScope(db).upsertEvents(other.id, [event("mine", 2000)]);
    const owners = async (who: Persona) =>
      (
        (await get(app, who, `/api/contacts/${contactId}/timeline`)).json() as {
          items: { kind: string; ts: number; ownerEmail: string | null }[];
        }
      ).items
        .filter((i) => i.kind === "event")
        .map((i) => [i.ts, i.ownerEmail]);
    expect(await owners(other)).toEqual([
      [2000, other.email],
      [1000, null],
    ]);
    expect(await owners(root)).toEqual([
      [2000, other.email],
      [1000, member.email],
    ]);
  });
});
