import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  GENERATED_DIR,
  generateTypes,
  readCommittedSchema,
  reduceSchema,
  ROOT_OBJECTS,
  STALWART_VERSION,
} from "../../scripts/gen-stalwart.ts";

const generator = join(
  import.meta.dirname,
  "..",
  "..",
  "scripts",
  "gen-stalwart.ts",
);

describe("Stalwart type generation", () => {
  it("rerun gives no diff: the committed types equal a fresh generation", () => {
    const fresh = generateTypes(readCommittedSchema());

    expect(generateTypes(readCommittedSchema())).toBe(fresh);
    expect(readFileSync(join(GENERATED_DIR, "types.ts"), "utf8")).toBe(fresh);
  });

  it("the --check command exits 0 on the committed files", () => {
    expect(() =>
      execFileSync(process.execPath, [generator, "--check"], { stdio: "pipe" }),
    ).not.toThrow();
  });

  it("is built from the Stalwart version the CRM targets and covers every root", () => {
    const schema = readCommittedSchema();

    expect(schema.meta.stalwartVersion).toBe(STALWART_VERSION);
    expect(schema.meta.fullSchemaSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(schema.objects)).toEqual([...ROOT_OBJECTS].sort());
  });

  it("reduction does not depend on key order and keeps only what the roots reference", () => {
    const full = {
      objects: {
        "x:A": { description: "a" },
        "x:Unused": { description: "u" },
      },
      schemas: {
        "x:A": { type: "single", schemaName: "x:A" },
        "x:B": { type: "single", schemaName: "x:B" },
        "x:Unused": { type: "single", schemaName: "x:Unused" },
      },
      fields: {
        "x:A": {
          properties: {
            b: {
              type: { type: "object", objectName: "x:B" },
              update: "mutable",
            },
            kind: {
              type: { type: "enum", enumName: "Kind" },
              update: "mutable",
            },
          },
        },
        "x:B": {
          properties: {
            n: {
              type: { type: "number", format: "integer" },
              update: "serverSet",
            },
          },
        },
        "x:Unused": { properties: {} },
      },
      enums: {
        Kind: [{ name: "one", label: "One" }],
        Other: [{ name: "two", label: "Two" }],
      },
    };
    const reversed = JSON.stringify(full, (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value,
    );

    const a = reduceSchema(JSON.stringify(full), ["x:A"]);
    const b = reduceSchema(reversed, ["x:A"]);

    expect(Object.keys(a.schemas)).toEqual(["x:A", "x:B"]);
    expect(Object.keys(a.enums)).toEqual(["Kind"]);
    expect(generateTypes({ ...a, meta: b.meta })).toBe(generateTypes(b));
    expect(generateTypes(a)).toContain("kind?: Kind;");
    // A server-set property is part of what is read, not of what is created.
    expect(generateTypes(a)).toMatch(/interface B \{\n {2}n: number;/);
    expect(generateTypes(a)).toMatch(/interface BInput \{\s*\}/);
  });
});
