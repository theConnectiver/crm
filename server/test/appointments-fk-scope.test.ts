import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

// SEC-4: an appointment cannot link a contact or deal the caller cannot see.

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const url = "/api/calendar/accounts/acc-a/appointments";
const meeting = {
  title: "Kick-off",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  participants: [],
};

async function setup() {
  ctx = await makeCalendarApp();
  const { db, a } = ctx;
  const roleId = Number(
    db
      .prepare(
        "insert into roles (name, permissions, created_at) values ('own', ?, 0)",
      )
      .run(
        JSON.stringify({ "*": { read: "own", write: "own", delete: "own" } }),
      ).lastInsertRowid,
  );
  const insert = (sql: string, ...args: unknown[]) =>
    Number(db.prepare(sql).run(...args).lastInsertRowid);
  const other = insert(
    "insert into users (stalwart_account_id, email, role, created_at) values ('acc-z', 'z@example.test', 'user', 0)",
  );
  const foreign = {
    contactId: insert(
      "insert into contact_refs (stalwart_id, owner_id) values ('c', ?)",
      other,
    ),
    dealId: insert(
      "insert into deals (name, stage, owner_id) values ('D', 'new', ?)",
      other,
    ),
  };
  return { ...ctx, a, db, roleId, foreign };
}

describe("appointment links stay inside the caller's scope", () => {
  it.each(["contactId", "dealId"] as const)(
    "answers 404 for a foreign %s when the role is limited to own rows",
    async (key) => {
      const { app, a, db, roleId, foreign } = await setup();
      db.prepare("update users set role_id = ?").run(roleId);
      const res = await app.inject({
        method: "POST",
        url,
        headers: a.headers,
        payload: { ...meeting, [key]: foreign[key] },
      });
      expect(res.statusCode).toBe(404);
      expect(
        (
          db.prepare("select count(*) as n from appointments").get() as {
            n: number;
          }
        ).n,
      ).toBe(0);
    },
  );

  it("still accepts the link for an unrestricted caller", async () => {
    const { app, a, foreign } = await setup();
    const res = await app.inject({
      method: "POST",
      url,
      headers: a.headers,
      payload: { ...meeting, contactId: foreign.contactId },
    });
    expect(res.statusCode).toBe(201);
  });
});
