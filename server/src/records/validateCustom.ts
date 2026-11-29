import type { Db } from "../db/open.ts";
import { HttpError } from "../errors.ts";

type FieldDef = {
  key: string;
  type: string;
  required: number;
  options: string | null;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

function typeError(def: FieldDef, value: unknown): string | null {
  switch (def.type) {
    case "text":
      return typeof value === "string" ? null : "must be a string";
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? null
        : "must be a number";
    case "boolean":
      return typeof value === "boolean" ? null : "must be a boolean";
    case "date":
      return typeof value === "string" && isDate(value)
        ? null
        : "must be a date as YYYY-MM-DD";
    case "select": {
      const options = JSON.parse(def.options ?? "[]") as string[];
      return typeof value === "string" && options.includes(value)
        ? null
        : "must be one of the field options";
    }
    default:
      return "has an unsupported field type";
  }
}

/**
 * Check a custom_data object against the field definitions of an entity, read
 * from the database on each call so a metadata change applies at once.
 * Unknown keys, wrong types and missing required fields give 422. The message
 * names keys only, never submitted values. A null value clears an optional field.
 */
export function validateCustom(
  db: Db,
  entity: string,
  customData: Record<string, unknown>,
): void {
  const defs = db
    .prepare(
      "select key, type, required, options from field_defs where entity = ?",
    )
    .all(entity) as FieldDef[];
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const problems: string[] = [];
  for (const [key, value] of Object.entries(customData)) {
    const def = byKey.get(key);
    if (!def) {
      problems.push(`custom_data.${key}: unknown field`);
      continue;
    }
    if (value === null) continue;
    const error = typeError(def, value);
    if (error) problems.push(`custom_data.${key}: ${error}`);
  }
  for (const def of defs) {
    if (def.required && (customData[def.key] ?? null) === null) {
      problems.push(`custom_data.${def.key}: required`);
    }
  }
  if (problems.length > 0) throw new HttpError(422, problems.join("; "));
}
