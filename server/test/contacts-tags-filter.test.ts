import { afterEach, describe, expect, it } from "vitest";
import { makeContactsApp } from "./contacts-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeContactsApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

const names = (res: { json: () => unknown }) =>
  (res.json() as { first_name: string }[]).map((r) => r.first_name).sort();

describe("contacts filtered by tags@cs", () => {
  const seed = async () => {
    ctx = await makeContactsApp();
    const { db, seedContact } = ctx;
    const tag = db.prepare("update contact_refs set tags = ? where id = ?");
    tag.run("[1]", seedContact("Ada", "L", "ada@x.example").id);
    tag.run("[1,2]", seedContact("Bob", "M", "bob@x.example").id);
    tag.run("[2]", seedContact("Cleo", "N", "cleo@x.example").id);
    seedContact("Dan", "O", "dan@x.example");
    return ctx;
  };
  const list = (c: NonNullable<typeof ctx>, tags: string) =>
    c.app.inject({
      method: "GET",
      url: `/api/contacts?tags@cs=${encodeURIComponent(tags)}`,
      headers: c.a.headers,
    });

  it("returns the contacts that carry one tag", async () => {
    const res = await list(await seed(), "{1}");
    expect(res.statusCode).toBe(200);
    expect(names(res)).toEqual(["Ada", "Bob"]);
  });

  it("returns only the contacts that carry all the listed tags", async () => {
    const res = await list(await seed(), "{1,2}");
    expect(names(res)).toEqual(["Bob"]);
  });

  it("returns nothing for a tag no contact carries, null tags included", async () => {
    const res = await list(await seed(), "{9}");
    expect(res.statusCode).toBe(200);
    expect(names(res)).toEqual([]);
  });

  it("treats an injection attempt as a plain value, refuses an empty list, and leaves the table intact", async () => {
    const c = await seed();
    const res = await list(c, "{1) or 1=1 --}");
    expect(res.statusCode).toBe(200);
    expect(names(res)).toEqual([]);
    const bad = await list(c, "{}");
    expect(bad.statusCode).toBe(400);
    expect(
      c.db.prepare("select count(*) as n from contact_refs").get(),
    ).toEqual({ n: 4 });
  });

  it.each(["custom_data", "email_jsonb", "phone_jsonb"])(
    "answers 400 to cs on %s, which would leak values",
    async (field) => {
      const c = await seed();
      const res = await c.app.inject({
        method: "GET",
        url: `/api/contacts?${field}@cs=${encodeURIComponent("{ada}")}`,
        headers: c.a.headers,
      });
      expect(res.statusCode).toBe(400);
    },
  );
});
