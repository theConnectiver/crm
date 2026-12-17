import { afterEach, describe, expect, it } from "vitest";
import { makeCalendarApp } from "./calendar-helpers.ts";

let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

async function setup() {
  const c = await makeCalendarApp();
  ctx = c;
  const call = (
    who: typeof c.root,
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    payload?: Record<string, unknown>,
  ) => c.app.inject({ method, url, headers: who.headers, payload });
  await call(c.root, "POST", "/api/objects", {
    key: "contract",
    label: "Contract",
    label_plural: "Contracts",
    fields: [{ key: "name", label: "Name", type: "text", required: true }],
  });
  const record = await call(c.root, "POST", "/api/objects/contract/records", {
    data: { name: "Secret deal" },
  });
  const recordId = (record.json() as { id: number }).id;
  const giveRole = (permissions: object) => {
    const roleId = Number(
      c.db
        .prepare(
          "insert into roles (name, permissions, created_at) values (?, ?, 0)",
        )
        .run(`r${Math.random()}`, JSON.stringify(permissions)).lastInsertRowid,
    );
    c.db
      .prepare("update users set role_id = ? where email = ?")
      .run(roleId, c.a.email);
  };
  return { ...c, call, recordId, giveRole };
}

describe("custom object records need the objects right", () => {
  it("refuses every record route to a role without the objects right, definitions stay readable", async () => {
    const t = await setup();
    t.giveRole({ contacts: { read: "all" } });
    const base = "/api/objects/contract/records";
    const results = await Promise.all([
      t.call(t.a, "GET", base),
      t.call(t.a, "GET", `${base}/${t.recordId}`),
      t.call(t.a, "POST", base, { data: { name: "x" } }),
      t.call(t.a, "PATCH", `${base}/${t.recordId}`, { data: { name: "y" } }),
      t.call(t.a, "DELETE", `${base}/${t.recordId}`),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([403, 403, 403, 403, 403]);
    expect((await t.call(t.a, "GET", "/api/objects")).statusCode).toBe(200);
    expect(
      (await t.call(t.root, "GET", `${base}/${t.recordId}`)).statusCode,
    ).toBe(200);
  });

  it("lets read-only access read but not write or delete", async () => {
    const t = await setup();
    t.giveRole({ objects: { read: "all" } });
    const base = "/api/objects/contract/records";
    expect((await t.call(t.a, "GET", `${base}/${t.recordId}`)).statusCode).toBe(
      200,
    );
    expect(
      (
        await t.call(t.a, "PATCH", `${base}/${t.recordId}`, {
          data: { name: "y" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await t.call(t.a, "DELETE", `${base}/${t.recordId}`)).statusCode,
    ).toBe(403);
  });

  it("refuses a role limited to own rows, since records are not filtered by owner", async () => {
    const t = await setup();
    t.giveRole({ objects: { read: "own" } });
    expect(
      (await t.call(t.a, "GET", `/api/objects/contract/records/${t.recordId}`))
        .statusCode,
    ).toBe(403);
  });

  it("keeps access for a wildcard role", async () => {
    const t = await setup();
    t.giveRole({ "*": { read: "all", write: "all", delete: "all" } });
    expect(
      (
        await t.call(
          t.a,
          "DELETE",
          `/api/objects/contract/records/${t.recordId}`,
        )
      ).statusCode,
    ).toBeLessThan(300);
  });

  it("lets write access create and update but not delete or read without read", async () => {
    const t = await setup();
    t.giveRole({ objects: { write: "all" } });
    const base = "/api/objects/contract/records";
    const created = await t.call(t.a, "POST", base, { data: { name: "n" } });
    expect(created.statusCode).toBeLessThan(300);
    const patched = await t.call(t.a, "PATCH", `${base}/${t.recordId}`, {
      data: { name: "y" },
    });
    expect(patched.statusCode).toBeLessThan(300);
    expect((await t.call(t.a, "GET", base)).statusCode).toBe(403);
    expect(
      (await t.call(t.a, "DELETE", `${base}/${t.recordId}`)).statusCode,
    ).toBe(403);
  });

  it("lets delete access delete but not read, create or update", async () => {
    const t = await setup();
    t.giveRole({ objects: { delete: "all" } });
    const base = "/api/objects/contract/records";
    expect((await t.call(t.a, "GET", base)).statusCode).toBe(403);
    expect(
      (await t.call(t.a, "POST", base, { data: { name: "n" } })).statusCode,
    ).toBe(403);
    expect(
      (
        await t.call(t.a, "PATCH", `${base}/${t.recordId}`, {
          data: { name: "y" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await t.call(t.a, "DELETE", `${base}/${t.recordId}`)).statusCode,
    ).toBeLessThan(300);
  });
});
