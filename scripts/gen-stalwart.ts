// Generates the TypeScript types of the Stalwart administration objects from
// the JSON schema that Stalwart 1.2.1 publishes for its own web interface.
//
//   node scripts/gen-stalwart.ts                  rewrite generated/types.ts
//   node scripts/gen-stalwart.ts --check          exit 1 if the file is stale
//   node scripts/gen-stalwart.ts --reduce FULL    rewrite generated/schema.json
//                                                 from a full schema file
//
// The full schema is 1.5 MB and describes about 170 objects; the CRM needs
// about twenty. `--reduce` keeps those roots and what they reference, so the committed
// schema stays reviewable. The types are a pure function of the committed
// schema: running the generator again must give no diff (tested).

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const STALWART_VERSION = "1.2.1";

/** Administration objects the CRM reads or writes, as named on the wire. */
export const ROOT_OBJECTS = [
  "x:Account",
  "x:ApiKey",
  "x:AcmeProvider",
  "x:AllowedIp",
  "x:AppPassword",
  "x:BlockedIp",
  "x:BlockedSender",
  "x:Certificate",
  "x:DkimSignature",
  "x:DmarcExternalReport",
  "x:DmarcInternalReport",
  "x:Domain",
  "x:Log",
  "x:MailingList",
  "x:QueuedMessage",
  "x:SafeSender",
  "x:SpamClassifier",
  "x:SpamSettings",
  "x:SpamTrainingSample",
  "x:TlsExternalReport",
  "x:TlsInternalReport",
] as const;

type FieldType = {
  type: string;
  nullable?: boolean;
  objectName?: string;
  enumName?: string;
  class?: FieldType;
  keyClass?: FieldType;
  valueClass?: FieldType;
};
type Property = {
  description?: string;
  type: FieldType;
  update: "mutable" | "serverSet" | "immutable";
};
type Variant = { name: string; schemaName?: string };
type SchemaEntry =
  | { type: "single"; schemaName: string }
  | { type: "multiple"; variants: Variant[] };

export type StalwartSchema = {
  meta: { stalwartVersion: string; fullSchemaSha256: string };
  objects: Record<string, { description: string }>;
  schemas: Record<string, SchemaEntry>;
  fields: Record<string, { properties: Record<string, Property> }>;
  enums: Record<string, { name: string; label: string }[]>;
};

type FullSchema = Omit<StalwartSchema, "meta" | "objects"> & {
  objects: Record<string, { description: string }>;
};

const sortKeys = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map(sortKeys) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    ) as T;
  }
  return value;
};

/** Keep the roots and everything they reference. Pure and deterministic. */
export function reduceSchema(
  fullText: string,
  roots: readonly string[] = ROOT_OBJECTS,
): StalwartSchema {
  const full = JSON.parse(fullText) as FullSchema;
  const schemas: StalwartSchema["schemas"] = {};
  const fields: StalwartSchema["fields"] = {};
  const enums: StalwartSchema["enums"] = {};
  const stack = [...roots];
  const collect = (type: FieldType | undefined): void => {
    if (!type) return;
    // An objectId only names the target: its schema is not needed.
    if (type.objectName && type.type !== "objectId")
      stack.push(type.objectName);
    if (type.enumName) {
      const values = full.enums[type.enumName];
      if (!values) throw new Error(`Unknown enum ${type.enumName}`);
      enums[type.enumName] = values.map(({ name, label }) => ({ name, label }));
    }
    collect(type.class);
    collect(type.keyClass);
    collect(type.valueClass);
  };
  while (stack.length > 0) {
    const name = stack.pop()!;
    if (name in schemas) continue;
    const entry = full.schemas[name];
    if (!entry) throw new Error(`Unknown schema ${name}`);
    schemas[name] = entry;
    if (entry.type === "multiple") {
      for (const variant of entry.variants) {
        if (variant.schemaName) stack.push(variant.schemaName);
      }
    } else {
      const own = full.fields[entry.schemaName];
      if (!own) throw new Error(`No fields for ${entry.schemaName}`);
      fields[entry.schemaName] = { properties: own.properties };
      for (const property of Object.values(own.properties)) {
        collect(property.type);
      }
    }
  }
  const objects: StalwartSchema["objects"] = {};
  for (const root of roots) {
    const object = full.objects[root];
    if (!object) throw new Error(`Unknown object ${root}`);
    objects[root] = { description: object.description };
  }
  // Labels of the multiple-schema variants are UI text: dropped.
  const trimmed: StalwartSchema["schemas"] = {};
  for (const [name, entry] of Object.entries(schemas)) {
    trimmed[name] =
      entry.type === "multiple"
        ? {
            type: "multiple",
            variants: entry.variants.map(({ name: variant, schemaName }) => ({
              name: variant,
              ...(schemaName ? { schemaName } : {}),
            })),
          }
        : entry;
  }
  const reduced: StalwartSchema = {
    meta: {
      stalwartVersion: STALWART_VERSION,
      fullSchemaSha256: createHash("sha256").update(fullText).digest("hex"),
    },
    objects,
    schemas: trimmed,
    fields,
    enums,
  };
  return sortKeys(reduced);
}

const typeName = (schema: string): string => {
  const bare = schema
    .replace(/^x:/, "")
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""));
  return bare.charAt(0).toUpperCase() + bare.slice(1);
};

const literal = (value: string): string => JSON.stringify(value);

const propertyKey = (key: string): string =>
  /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : literal(key);

type Mode = "read" | "input";

/** A map keyed by an enum is sparse: only the keys present are listed. */
function keyedRecord(key: FieldType, value: string, mode: Mode): string {
  const record = `Record<${renderType(key, mode)}, ${value}>`;
  return key.type === "enum" ? `Partial<${record}>` : record;
}

function renderType(type: FieldType, mode: Mode): string {
  const nullable = type.nullable ? " | null" : "";
  switch (type.type) {
    case "string":
    case "blobId":
    case "utcDateTime":
      return `string${nullable}`;
    case "boolean":
      return "boolean";
    case "number":
      return `number${nullable}`;
    case "objectId":
      return `Id${nullable}`;
    case "enum":
      return `${typeName(type.enumName!)}${nullable}`;
    case "object":
      return `${typeName(type.objectName!)}${mode === "input" ? "Input" : ""}${nullable}`;
    case "objectList":
      return `Record<string, ${typeName(type.objectName!)}${mode === "input" ? "Input" : ""}>`;
    case "set":
      return keyedRecord(type.class!, "true", mode);
    case "map":
      return keyedRecord(
        type.keyClass!,
        renderType(type.valueClass!, mode),
        mode,
      );
    default:
      throw new Error(`Unsupported field type ${type.type}`);
  }
}

function renderInterface(
  schema: StalwartSchema,
  name: string,
  mode: Mode,
): string {
  const entry = schema.schemas[name] as { schemaName: string };
  const properties = schema.fields[entry.schemaName]!.properties;
  const lines: string[] = [];
  for (const key of Object.keys(properties)) {
    const property = properties[key]!;
    if (mode === "input" && property.update === "serverSet") continue;
    const optional = mode === "input" ? "?" : "";
    const doc = property.description
      ? `  /** ${property.description.replace(/\s+/g, " ").replace(/\*\//g, "* /")} */\n`
      : "";
    lines.push(
      `${doc}  ${propertyKey(key)}${optional}: ${renderType(property.type, mode)};`,
    );
  }
  const suffix = mode === "input" ? "Input" : "";
  return `export interface ${typeName(name)}${suffix} {\n${lines.join("\n")}\n}\n`;
}

function renderUnion(schema: StalwartSchema, name: string, mode: Mode): string {
  const entry = schema.schemas[name] as { variants: Variant[] };
  const suffix = mode === "input" ? "Input" : "";
  const members = entry.variants.map((variant) =>
    variant.schemaName
      ? `  | ({ "@type": ${literal(variant.name)} } & ${typeName(variant.schemaName)}${suffix})`
      : `  | { "@type": ${literal(variant.name)} }`,
  );
  return `export type ${typeName(name)}${suffix} =\n${members.join("\n")};\n`;
}

/** Render `generated/types.ts`. Pure: same schema, same bytes. */
export function generateTypes(schema: StalwartSchema): string {
  const out: string[] = [
    `// Generated by scripts/gen-stalwart.ts from the schema of Stalwart ${schema.meta.stalwartVersion}.`,
    `// Source schema sha256: ${schema.meta.fullSchemaSha256}`,
    "// Do not edit: run `node scripts/gen-stalwart.ts` instead.",
    "",
    "/** Identifier of an object on the server. */",
    "export type Id = string;",
    "",
    "/** Every stored administration object carries its id. */",
    "export type WithId<T> = T & { id: Id };",
    "",
  ];
  const names = new Map<string, string>();
  for (const name of [
    ...Object.keys(schema.schemas),
    ...Object.keys(schema.enums),
  ]) {
    const type = typeName(name);
    const clash = names.get(type);
    if (clash !== undefined && clash !== name) {
      throw new Error(`Type name ${type} is used by ${clash} and ${name}`);
    }
    names.set(type, name);
  }
  for (const [name, values] of Object.entries(schema.enums)) {
    const members = values.map((v) => literal(v.name)).join(" | ");
    out.push(`export type ${typeName(name)} = ${members};`, "");
  }
  for (const name of Object.keys(schema.schemas)) {
    const entry = schema.schemas[name]!;
    for (const mode of ["read", "input"] as const) {
      out.push(
        entry.type === "single"
          ? renderInterface(schema, name, mode)
          : renderUnion(schema, name, mode),
      );
    }
  }
  const roots = Object.keys(schema.objects);
  out.push(
    "/** Objects stored on the server, by their wire name (`x:Domain`). */",
    "export interface AdminObjects {",
    ...roots.map((r) => `  ${literal(r)}: WithId<${typeName(r)}>;`),
    "}",
    "",
    "/** What a create call accepts: server-set properties are left out. */",
    "export interface AdminObjectInputs {",
    ...roots.map((r) => `  ${literal(r)}: ${typeName(r)}Input;`),
    "}",
    "",
    "export type AdminObjectName = keyof AdminObjects;",
    "",
    `export const ADMIN_OBJECT_NAMES = [${roots.map(literal).join(", ")}] as const satisfies readonly AdminObjectName[];`,
    "",
  );
  return out.join("\n");
}

const here = dirname(fileURLToPath(import.meta.url));
export const GENERATED_DIR = join(
  here,
  "..",
  "server",
  "src",
  "stalwart",
  "admin",
  "generated",
);

export function readCommittedSchema(): StalwartSchema {
  return JSON.parse(
    readFileSync(join(GENERATED_DIR, "schema.json"), "utf8"),
  ) as StalwartSchema;
}

function main(argv: string[]): number {
  const typesPath = join(GENERATED_DIR, "types.ts");
  const reduceAt = argv.indexOf("--reduce");
  if (reduceAt >= 0) {
    const source = argv[reduceAt + 1];
    if (!source) throw new Error("--reduce needs the full schema file");
    const reduced = reduceSchema(readFileSync(source, "utf8"));
    writeFileSync(
      join(GENERATED_DIR, "schema.json"),
      `${JSON.stringify(reduced, null, 1)}\n`,
    );
  }
  const text = generateTypes(readCommittedSchema());
  if (argv.includes("--check")) {
    if (readFileSync(typesPath, "utf8") !== text) {
      console.error(
        "generated/types.ts is stale: run node scripts/gen-stalwart.ts",
      );
      return 1;
    }
    return 0;
  }
  writeFileSync(typesPath, text);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
