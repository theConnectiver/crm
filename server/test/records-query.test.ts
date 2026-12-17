import { describe, expect, it } from "vitest";
import { HttpError } from "../src/errors.ts";
import { entityOf } from "../src/records/entities.ts";
import { buildListQuery } from "../src/records/query.ts";

const companies = entityOf("companies");

describe("buildListQuery filters", () => {
  const cases: [string, Record<string, string>, string, unknown[]][] = [
    ["plain value means eq", { name: "Acme" }, `"name" = ?`, ["Acme"]],
    ["eq", { "name@eq": "Acme" }, `"name" = ?`, ["Acme"]],
    ["neq", { "name@neq": "Acme" }, `"name" <> ?`, ["Acme"]],
    ["gt on integer", { "size@gt": "10" }, `"size" > ?`, [10]],
    ["gte", { "size@gte": "10" }, `"size" >= ?`, [10]],
    ["lt", { "size@lt": "-3" }, `"size" < ?`, [-3]],
    ["lte", { "size@lte": "0" }, `"size" <= ?`, [0]],
    ["like", { "name@like": "Ac%" }, `"name" like ?`, ["Ac%"]],
    [
      "ilike",
      { "name@ilike": "%CM%" },
      `lower("name") like lower(?)`,
      ["%CM%"],
    ],
    ["in", { "id@in": "1,2,3" }, `"id" in (?, ?, ?)`, [1, 2, 3]],
    ["in with parentheses", { "id@in": "(4,5)" }, `"id" in (?, ?)`, [4, 5]],
    ["nin", { "id@nin": "1,2" }, `"id" not in (?, ?)`, [1, 2]],
    ["is null", { "sector@is": "null" }, `"sector" is null`, []],
    ["is notnull", { "sector@is": "notnull" }, `"sector" is not null`, []],
  ];
  it.each(cases)("%s", (_label, query, sql, params) => {
    const built = buildListQuery(companies, query);
    expect(built.where).toBe(`where ${sql}`);
    expect(built.params).toEqual(params);
  });

  it("combines several filters with AND", () => {
    const built = buildListQuery(companies, { "size@gt": "1", name: "x" });
    expect(built.where).toBe(`where "size" > ? and "name" = ?`);
    expect(built.params).toEqual([1, "x"]);
  });

  const rejected: [string, Record<string, string>][] = [
    ["unknown field", { nope: "1" }],
    ["prototype key", { __proto__x: "1", constructor: "1" }],
    ["unknown operator", { "name@regex": "a" }],
    ["operator with SQL", { "name@eq; drop table companies": "a" }],
    ["field with SQL", { 'name" or 1=1 --': "a" }],
    ["non-integer for integer column", { "size@gt": "1 or 1=1" }],
    ["like on integer", { "size@like": "1%" }],
    ["json column", { "custom_data@eq": "{}" }],
    ["bad is value", { "name@is": "true" }],
    ["empty in", { "id@in": "" }],
    ["empty nin", { "id@nin": "" }],
    ["too many in values", { "id@in": Array(101).fill("1").join(",") }],
  ];
  it.each(rejected)("rejects %s with 400", (_label, query) => {
    expect(() => buildListQuery(companies, query)).toThrow(HttpError);
    try {
      buildListQuery(companies, query);
    } catch (error) {
      expect((error as HttpError).statusCode).toBe(400);
    }
  });

  it("keeps hostile values out of the SQL text", () => {
    const hostile = "x'; drop table companies; --";
    const built = buildListQuery(companies, { name: hostile });
    expect(built.where).not.toContain("drop");
    expect(built.params).toEqual([hostile]);
  });
});

describe("buildListQuery tags@cs (contains)", () => {
  const contacts = entityOf("contacts");
  const exists = `exists (select 1 from json_each(case when json_valid("tags") then "tags" else '[]' end) where value = ?)`;

  it("matches one tag with a bound parameter", () => {
    const built = buildListQuery(contacts, { "tags@cs": "{3}" });
    expect(built.where).toBe(`where ${exists}`);
    expect(built.params).toEqual([3]);
  });

  it("requires every listed tag", () => {
    const built = buildListQuery(contacts, { "tags@cs": "{1,2}" });
    expect(built.where).toBe(`where ${exists} and ${exists}`);
    expect(built.params).toEqual([1, 2]);
  });

  it.each([
    ["empty list", "{}"],
    ["blank item", "{1,,2}"],
    ["too many values", `{${Array(21).fill("1").join(",")}}`],
  ])("refuses %s with 400", (_label, raw) => {
    expect(() => buildListQuery(contacts, { "tags@cs": raw })).toThrow(
      HttpError,
    );
  });

  it("refuses cs on a text column and other operators on a list column", () => {
    expect(() => buildListQuery(contacts, { "status@cs": "{a}" })).toThrow(
      HttpError,
    );
    expect(() => buildListQuery(contacts, { "tags@eq": "[1]" })).toThrow(
      HttpError,
    );
  });

  it("keeps a hostile value out of the SQL text", () => {
    const hostile = "1) or 1=1; drop table contact_refs; --";
    const built = buildListQuery(contacts, { "tags@cs": `{${hostile}}` });
    expect(built.where).not.toContain("drop");
    expect(built.where).not.toContain("1=1");
    expect(built.params).toEqual([hostile]);
  });
});

describe("buildListQuery cs allow-list", () => {
  const contacts = entityOf("contacts");
  it.each(["custom_data", "email_jsonb", "phone_jsonb", "avatar"])(
    "refuses cs on contacts.%s",
    (field) => {
      expect(() =>
        buildListQuery(contacts, { [`${field}@cs`]: "{a}" }),
      ).toThrow(HttpError);
    },
  );

  it("refuses cs on an unlisted column of another entity and allows deals.contact_ids", () => {
    const deals = entityOf("deals");
    expect(() => buildListQuery(deals, { "custom_data@cs": "{a}" })).toThrow(
      HttpError,
    );
    expect(() => buildListQuery(companies, { "logo@cs": "{a}" })).toThrow(
      HttpError,
    );
    expect(buildListQuery(deals, { "contact_ids@cs": "{3}" }).params).toEqual([
      3,
    ]);
  });
});

describe("buildListQuery sort and pagination", () => {
  it("defaults to id ascending, 25 rows, offset 0", () => {
    const built = buildListQuery(companies, {});
    expect(built).toMatchObject({
      where: "",
      orderBy: `"id" asc`,
      limit: 25,
      offset: 0,
    });
  });

  const sorts: [string, string][] = [
    ["name", `"name" asc, "id" asc`],
    ["name.desc", `"name" desc, "id" asc`],
    ["size.desc,name.asc", `"size" desc, "name" asc, "id" asc`],
    ["id.desc", `"id" desc`],
    ["name.asc,name.desc", `"name" asc, "id" asc`],
  ];
  it.each(sorts)("order=%s", (order, sql) => {
    expect(buildListQuery(companies, { order }).orderBy).toBe(sql);
  });

  it.each([
    "nope",
    "name.sideways",
    "custom_data",
    'name"; drop table x',
    "name.asc.extra",
    "a,b,c,d,e,f",
  ])("rejects order=%s", (order) => {
    expect(() => buildListQuery(companies, { order })).toThrow(HttpError);
  });

  const accepted: [Record<string, string>, number, number][] = [
    [{ limit: "1" }, 1, 0],
    [{ limit: "1000", offset: "50" }, 1000, 50],
    [{ offset: "7" }, 25, 7],
  ];
  it.each(accepted)("accepts %j", (query, limit, offset) => {
    expect(buildListQuery(companies, query)).toMatchObject({ limit, offset });
  });

  const bad: Record<string, string>[] = [
    { limit: "0" },
    { limit: "1001" },
    { limit: "-1" },
    { limit: "abc" },
    { offset: "-1" },
    { offset: "1.5" },
  ];
  it.each(bad)("rejects %j", (query) => {
    expect(() => buildListQuery(companies, query)).toThrow(HttpError);
  });
});
