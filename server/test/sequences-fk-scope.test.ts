import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

// SEC-14: enrolling in a sequence cannot target a contact or deal outside the caller's read scope.

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

async function setup() {
  ctx = await makeCalendarApp();
  const { db, app, a } = ctx;
  const insert = (sql: string, ...args: unknown[]) =>
    Number(db.prepare(sql).run(...args).lastInsertRowid);
  const roleId = insert(
    "insert into roles (name, permissions, created_at) values ('own', ?, 0)",
    // The route demands write on every task row; reading contacts and deals stays limited.
    JSON.stringify({
      "*": { read: "own", write: "own", delete: "own" },
      tasks: { read: "all", write: "all", delete: "all" },
    }),
  );
  const me = Number(
    (
      db
        .prepare("select id from users where stalwart_account_id = 'acc-a'")
        .get() as { id: number }
    ).id,
  );
  const other = insert(
    "insert into users (stalwart_account_id, email, role, created_at) values ('acc-z', 'z@example.test', 'user', 0)",
  );
  let seed = 0;
  const contact = (owner: number) =>
    insert(
      "insert into contact_refs (stalwart_id, owner_id) values (?, ?)",
      `c${(seed += 1)}`,
      owner,
    );
  const deal = (owner: number, contactId: number) =>
    insert(
      "insert into deals (name, stage, owner_id, contact_ids) values ('D', 'new', ?, ?)",
      owner,
      JSON.stringify([contactId]),
    );
  const seq = await app.inject({
    method: "POST",
    url: "/api/sequences",
    headers: a.headers,
    payload: { name: "Relance", steps: [{ dayOffset: 0, text: "Appeler" }] },
  });
  const sequenceId = (seq.json() as { id: number }).id;
  const enroll = (payload: object) =>
    app.inject({
      method: "POST",
      url: `/api/sequences/${sequenceId}/enroll`,
      headers: a.headers,
      payload,
    });
  const counts = () =>
    db
      .prepare(
        "select (select count(*) from sequence_enrollments) as e, (select count(*) from tasks) as t",
      )
      .get() as { e: number; t: number };
  db.prepare("update users set role_id = ?").run(roleId);
  return { enroll, counts, contact, deal, me, other };
}

describe("sequence enrollment stays inside the caller's scope", () => {
  it("answers 404 for a foreign contact and enrolls nothing", async () => {
    const { enroll, counts, contact, other } = await setup();
    const res = await enroll({ contactId: contact(other) });
    expect(res.statusCode).toBe(404);
    expect(counts()).toEqual({ e: 0, t: 0 });
  });

  it("answers 404 for a deal of someone else and enrolls nothing", async () => {
    const { enroll, counts, contact, deal, me, other } = await setup();
    const res = await enroll({ dealId: deal(other, contact(me)) });
    expect(res.statusCode).toBe(404);
    expect(counts()).toEqual({ e: 0, t: 0 });
  });

  it("answers 404 for an own deal whose first contact is foreign", async () => {
    const { enroll, counts, contact, deal, me, other } = await setup();
    const res = await enroll({ dealId: deal(me, contact(other)) });
    expect(res.statusCode).toBe(404);
    expect(counts()).toEqual({ e: 0, t: 0 });
  });

  it("enrolls an in-scope contact and an in-scope deal", async () => {
    const { enroll, contact, deal, me } = await setup();
    expect((await enroll({ contactId: contact(me) })).statusCode).toBe(201);
    expect((await enroll({ dealId: deal(me, contact(me)) })).statusCode).toBe(
      201,
    );
  });
});
