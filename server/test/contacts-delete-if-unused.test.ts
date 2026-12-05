import { afterEach, describe, expect, it } from "vitest";
import { makeContactsApp } from "./contacts-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

type Ctx = NonNullable<typeof ctx>;

const guardedDelete = (c: Ctx, id: number) =>
  c.app.inject({
    method: "DELETE",
    url: `/api/contacts/${id}?ifUnused=1`,
    headers: c.a.headers,
  });

const exists = (c: Ctx, id: number) =>
  c.db.prepare("select 1 from contact_refs where id = ?").get(id) !== undefined;

/** One way for something else to hang on the contact, each by a different user or table. */
const references: Record<string, (c: Ctx, id: number) => void> = {
  "a note": (c, id) =>
    c.db
      .prepare("insert into contact_notes (contact_id, text) values (?, 'n')")
      .run(id),
  "a task": (c, id) =>
    c.db
      .prepare("insert into tasks (contact_id, text) values (?, 't')")
      .run(id),
  "an appointment": (c, id) =>
    c.db
      .prepare(
        `insert into appointments (uid, organizer_account_id, contact_id, resource_href)
         values ('ev-1', 'acc-b', ?, '/dav/ev.ics')`,
      )
      .run(id),
  "a deal": (c, id) =>
    c.db
      .prepare(
        "insert into deals (name, stage, contact_ids) values ('D', 'lead', ?)",
      )
      .run(JSON.stringify([7, id])),
  "a mail link of another user": (c, id) => {
    const other = c.db
      .prepare("select id from users where stalwart_account_id = 'acc-b'")
      .get() as { id: number };
    c.db
      .prepare(
        `insert into mail_links (user_id, account_id, message_id, entity_type, entity_id)
         values (?, 'acc-b', 'm1', 'contact', ?)`,
      )
      .run(other.id, id);
  },
};

describe("guarded contact delete (?ifUnused=1)", () => {
  it.each(Object.keys(references))(
    "answers 409 and keeps the contact when %s references it",
    async (kind) => {
      ctx = await makeContactsApp();
      const { id, stalwartId } = ctx.seedContact("Ada", "L", "ada@x.example");
      references[kind]!(ctx, id);

      const res = await guardedDelete(ctx, id);

      expect(res.statusCode).toBe(409);
      expect(exists(ctx, id)).toBe(true);
      expect(ctx.server.card(stalwartId)).toBeDefined();
    },
  );

  it("deletes the contact when nothing references it", async () => {
    ctx = await makeContactsApp();
    const { id, stalwartId } = ctx.seedContact("Ada", "L", "ada@x.example");
    ctx.db
      .prepare(
        "insert into deals (name, stage, contact_ids) values ('D', 'lead', '[99]')",
      )
      .run();

    const res = await guardedDelete(ctx, id);

    expect(res.statusCode).toBe(200);
    expect(exists(ctx, id)).toBe(false);
    expect(ctx.server.card(stalwartId)).toBeUndefined();
  });

  it("still deletes a referenced contact on the plain delete", async () => {
    ctx = await makeContactsApp();
    const { id } = ctx.seedContact("Ada", "L", "ada@x.example");
    references["a task"]!(ctx, id);

    const res = await ctx.app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: ctx.a.headers,
    });

    expect(res.statusCode).toBe(200);
    expect(exists(ctx, id)).toBe(false);
  });
});
