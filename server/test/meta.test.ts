import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { Db } from "../src/db/open.ts";
import { makeApp, makeBareApp } from "./helpers.ts";

let app: FastifyInstance;
let db: Db;
beforeEach(async () => {
  ({ app, db } = await makeApp());
});
afterEach(async () => {
  await app.close();
  db.close();
});

const send = (method: string, url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as object } as never) as Promise<{
    statusCode: number;
    json: () => any;
  }>;

const field = (key: string, type: string, extra: object = {}) =>
  send("POST", "/api/meta/fields", {
    entity: "companies",
    key,
    label: key,
    type,
    ...extra,
  });

describe("changes apply without restart", () => {
  it("shows a new field in the entity schema in the same process", async () => {
    const before = await send("GET", "/api/meta/schema/companies");
    expect(before.json().fields).toEqual([]);
    const created = await field("tier", "select", { options: ["a", "b"] });
    expect(created.statusCode).toBe(201);
    const after = await send("GET", "/api/meta/schema/companies");
    expect(after.json().fields).toMatchObject([
      { key: "tier", type: "select", options: ["a", "b"], required: false },
    ]);
  });

  it("applies a new field to the next record write and a removed one stops being accepted", async () => {
    const bad = await send("POST", "/api/companies", {
      name: "A",
      custom_data: { tier: "a" },
    });
    expect(bad.statusCode).toBe(422);
    const f = await field("tier", "text");
    const ok = await send("POST", "/api/companies", {
      name: "A",
      custom_data: { tier: "a" },
    });
    expect(ok.statusCode).toBe(201);
    await send("DELETE", `/api/meta/fields/${f.json().id}`);
    const gone = await send("PATCH", "/api/companies/1", {
      custom_data: { tier: "b" },
    });
    expect(gone.statusCode).toBe(422);
  });
});

describe("custom_data validation", () => {
  beforeEach(async () => {
    await field("size_hint", "number");
    await field("since", "date");
    await field("vip", "boolean");
    await field("tier", "select", { options: ["gold", "silver"] });
  });
  const create = (custom_data: unknown) =>
    send("POST", "/api/companies", { name: "A", custom_data });

  it("accepts valid values and null", async () => {
    const res = await create({
      size_hint: 3.5,
      since: "2026-02-28",
      vip: true,
      tier: "gold",
    });
    expect(res.statusCode).toBe(201);
    const cleared = await send("PATCH", "/api/companies/1", {
      custom_data: { vip: null },
    });
    expect(cleared.statusCode).toBe(200);
  });

  it.each([
    ["number as string", { size_hint: "3" }],
    ["boolean as string", { vip: "true" }],
    ["invalid calendar date", { since: "2026-02-30" }],
    ["date with time", { since: "2026-02-01T10:00:00Z" }],
    ["select outside options", { tier: "bronze" }],
    ["unknown key", { nope: 1 }],
  ])("rejects %s with 422", async (_l, data) => {
    const res = await create(data);
    expect(res.statusCode).toBe(422);
    expect(JSON.stringify(res.json())).not.toContain("bronze");
  });

  it("rejects a bad value on update too and keeps the record unchanged", async () => {
    await create({ vip: true });
    const res = await send("PATCH", "/api/companies/1", {
      custom_data: { vip: 1 },
    });
    expect(res.statusCode).toBe(422);
    expect((await send("GET", "/api/companies/1")).json().custom_data).toEqual({
      vip: true,
    });
  });

  it("requires a required field on create and on custom_data updates", async () => {
    await field("code", "text", { required: true });
    expect((await create({})).statusCode).toBe(422);
    expect((await create({ code: "x" })).statusCode).toBe(201);
    const res = await send("PATCH", "/api/companies/1", {
      custom_data: { vip: true },
    });
    expect(res.statusCode).toBe(422);
  });
});

describe("definition validation", () => {
  it.each([
    [
      "invalid field type",
      { entity: "companies", key: "a", label: "A", type: "money" },
    ],
    [
      "select without options",
      { entity: "companies", key: "a", label: "A", type: "select" },
    ],
    [
      "options on a text field",
      {
        entity: "companies",
        key: "a",
        label: "A",
        type: "text",
        options: ["x"],
      },
    ],
    [
      "bad key",
      { entity: "companies", key: "Bad Key", label: "A", type: "text" },
    ],
    [
      "entity without custom fields",
      { entity: "contacts_summary", key: "a", label: "A", type: "text" },
    ],
    [
      "unknown property",
      { entity: "companies", key: "a", label: "A", type: "text", x: 1 },
    ],
  ])("rejects %s with 422", async (_l, payload) => {
    expect((await send("POST", "/api/meta/fields", payload)).statusCode).toBe(
      422,
    );
  });

  it("refuses a duplicate key with 409 and a type change with 422", async () => {
    const f = await field("a", "text");
    expect((await field("a", "number")).statusCode).toBe(409);
    const res = await send("PATCH", `/api/meta/fields/${f.json().id}`, {
      type: "number",
    });
    expect(res.statusCode).toBe(422);
    const ok = await send("PATCH", `/api/meta/fields/${f.json().id}`, {
      label: "Renamed",
      required: true,
    });
    expect(ok.json()).toMatchObject({ label: "Renamed", required: true });
  });
});

describe("pipelines, stages and views", () => {
  it("creates a pipeline with ordered stages and drops them with the pipeline", async () => {
    const p = (
      await send("POST", "/api/meta/pipelines", {
        key: "sales",
        label: "Sales",
      })
    ).json();
    await send("POST", "/api/meta/stages", {
      pipeline_id: p.id,
      key: "won",
      label: "Won",
      position: 2,
    });
    await send("POST", "/api/meta/stages", {
      pipeline_id: p.id,
      key: "new",
      label: "New",
      position: 1,
    });
    const list = (await send("GET", "/api/meta/stages")).json();
    expect(list.map((s: { key: string }) => s.key)).toEqual(["new", "won"]);
    const orphan = await send("POST", "/api/meta/stages", {
      pipeline_id: 99,
      key: "x",
      label: "X",
    });
    expect(orphan.statusCode).toBe(422);
    await send("DELETE", `/api/meta/pipelines/${p.id}`);
    expect((await send("GET", "/api/meta/stages")).json()).toEqual([]);
  });

  it("stores a saved view and reads it back", async () => {
    const v = await send("POST", "/api/meta/views", {
      entity: "deals",
      name: "Open",
      filters: { "stage@neq": "won" },
      columns: ["name", "amount"],
    });
    expect(v.statusCode).toBe(201);
    expect(
      (await send("GET", `/api/meta/views/${v.json().id}`)).json(),
    ).toMatchObject({
      filters: { "stage@neq": "won" },
      sort: null,
      columns: ["name", "amount"],
    });
  });
});

describe("audit and access", () => {
  it("audits create, update and delete of definitions", async () => {
    const f = await field("a", "text");
    await send("PATCH", `/api/meta/fields/${f.json().id}`, { label: "B" });
    await send("DELETE", `/api/meta/fields/${f.json().id}`);
    const rows = db
      .prepare("select action, entity from audit_log order by id")
      .all();
    expect(rows).toEqual([
      { action: "create", entity: "meta:fields" },
      { action: "update", entity: "meta:fields" },
      { action: "delete", entity: "meta:fields" },
    ]);
  });

  it("lets a read token read but not write, and refuses anonymous calls", async () => {
    const { app: bare, db: bareDb } = await makeBareApp();
    const read = bare.tokens.create("r", "read").token;
    const h = { authorization: `Bearer ${read}` };
    expect(
      (
        await bare.inject({
          method: "GET",
          url: "/api/meta/fields",
          headers: h,
        })
      ).statusCode,
    ).toBe(200);
    const post = await bare.inject({
      method: "POST",
      url: "/api/meta/fields",
      headers: h,
      payload: { entity: "companies", key: "a", label: "A", type: "text" },
    });
    expect(post.statusCode).toBe(403);
    expect(
      (await bare.inject({ method: "GET", url: "/api/meta/fields" }))
        .statusCode,
    ).toBe(401);
    await bare.close();
    bareDb.close();
  });
});

describe("deleting a field purges its values", () => {
  it("removes the key from records, keeps them writable, and audits each record", async () => {
    const f = await field("tier", "text");
    const created = await send("POST", "/api/companies", {
      name: "A",
      custom_data: { tier: "gold" },
    });
    const recordId = created.json().id;
    const deleted = await send("DELETE", `/api/meta/fields/${f.json().id}`);
    expect(deleted.statusCode).toBe(200);
    const after = await send("GET", `/api/companies/${recordId}`);
    expect(after.json().custom_data).not.toHaveProperty("tier");
    const patched = await send("PATCH", `/api/companies/${recordId}`, {
      name: "B",
    });
    expect(patched.statusCode).toBe(200);
    const rows = db
      .prepare(
        "select entity, record_id, cause from audit_log where cause like 'purge:%'",
      )
      .all();
    expect(rows).toEqual([
      {
        entity: "companies",
        record_id: recordId,
        cause: `purge:fields:${f.json().id}`,
      },
    ]);
  });
});
