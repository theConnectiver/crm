import { afterEach, describe, expect, it } from "vitest";
import { makeContactsApp } from "./contacts-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});
// A fresh install: the shared address book does not exist yet.
const fresh = async () => (ctx = await makeContactsApp({ bookReady: false }));

const bookRow = (c: NonNullable<typeof ctx>) =>
  c.db.prepare("select address_book_id, migrated_at from shared_book").get() as
    | { address_book_id: string; migrated_at: string | null }
    | undefined;

const bookCreations = (c: NonNullable<typeof ctx>) =>
  c.server.apiCalls("AddressBook/set").length;

describe("contact create on a fresh install", () => {
  it("prepares the shared book by itself, then creates the card in it: 201, no 503", async () => {
    const c = await fresh();
    expect(bookRow(c)).toBeUndefined();

    const res = await c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: c.a.headers,
      payload: { first_name: "Ada", last_name: "Lovelace" },
    });

    expect(res.statusCode).toBe(201);
    const book = bookRow(c)!;
    expect(book.migrated_at).not.toBeNull();
    expect(res.json().address_book_id).toBe(book.address_book_id);
    expect(c.server.card(res.json().stalwart_id)!.addressBookIds).toEqual({
      [book.address_book_id]: true,
    });
  });

  it("prepares the book once: later creates, and creates that overlap, reuse it", async () => {
    const c = await fresh();
    const create = (first: string) =>
      c.app.inject({
        method: "POST",
        url: "/api/contacts",
        headers: c.a.headers,
        payload: { first_name: first, last_name: "Test" },
      });

    const overlapping = await Promise.all([create("One"), create("Two")]);
    const later = await create("Three");

    expect([...overlapping, later].map((r) => r.statusCode)).toEqual([
      201, 201, 201,
    ]);
    expect(bookCreations(c)).toBe(1);
    expect(c.server.count()).toBe(3);
  });

  it("copies the cards of the account's own book on the way and keeps an existing contact editable and deletable", async () => {
    const c = await fresh();
    const oldId = c.server.seed(
      {
        "@type": "Card",
        version: "1.0",
        name: {
          "@type": "Name",
          components: [
            { "@type": "NameComponent", kind: "given", value: "Grace" },
            { "@type": "NameComponent", kind: "surname", value: "Hopper" },
          ],
        },
        emails: { e1: { "@type": "EmailAddress", address: "grace@x.example" } },
      },
      "ab1",
    );
    const row = c.db
      .prepare(
        "insert into contact_refs (stalwart_id, first_name, last_name) values (?, 'Grace', 'Hopper')",
      )
      .run(oldId);
    const id = Number(row.lastInsertRowid);

    const edit = await c.app.inject({
      method: "PATCH",
      url: `/api/contacts/${id}`,
      headers: c.a.headers,
      payload: { title: "Admiral" },
    });

    expect(edit.statusCode).toBe(200);
    expect(edit.json()).toMatchObject({
      title: "Admiral",
      address_book_id: bookRow(c)!.address_book_id,
    });
    expect(edit.json().stalwart_id).not.toBe(oldId);
    // The old card stays where it was: it is the way back.
    expect(c.server.card(oldId)).toBeDefined();

    const gone = await c.app.inject({
      method: "DELETE",
      url: `/api/contacts/${id}`,
      headers: c.a.headers,
    });
    expect(gone.statusCode).toBe(200);
    expect(c.server.card(edit.json().stalwart_id)).toBeUndefined();
  });

  it("answers 503 and creates nothing when Stalwart cannot be reached to prepare the book", async () => {
    const c = await fresh();
    c.server.failNext({ status: 403 });

    const res = await c.app.inject({
      method: "POST",
      url: "/api/contacts",
      headers: c.a.headers,
      payload: { first_name: "Ada", last_name: "Lovelace" },
    });

    expect(res.statusCode).toBe(503);
    expect(
      c.db.prepare("select count(*) as n from contact_refs").get(),
    ).toEqual({ n: 0 });
    expect(bookRow(c)).toBeUndefined();
  });
});
