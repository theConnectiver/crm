import * as Papa from "papaparse";

/** Rows shown in the preview. */
export const PREVIEW_ROWS = 5;
/** Columns shown in the preview, so it fits a 360 px screen without a page scroll. */
export const PREVIEW_COLUMNS = 4;
/** Largest file the preview reads, so a huge drop cannot freeze the page. */
export const MAX_PREVIEW_BYTES = 10 * 1024 * 1024;

const JSON_ENTITIES = ["sales", "companies", "contacts", "notes", "tasks"];

export type ImportPreview = {
  kind: "csv" | "json";
  columns: string[];
  rows: string[][];
  /** Number of records found in the whole file. */
  total: number;
  /** JSON only: records found per entity (entities with none are left out). */
  counts: Record<string, number>;
};

const isScalar = (value: unknown) =>
  value == null || ["string", "number", "boolean"].includes(typeof value);

/** Objects and arrays are shown as their JSON, never as "[object Object]". */
const toCell = (value: unknown) => {
  if (value == null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

/** Thrown when a file is over MAX_PREVIEW_BYTES; the page shows its own message. */
export class FileTooLargeError extends Error {}

const previewOfRecords = (
  records: Record<string, unknown>[],
  columns: string[],
) =>
  records
    .slice(0, PREVIEW_ROWS)
    .map((record) => columns.map((column) => toCell(record[column])));

const previewCsv = (text: string): ImportPreview => {
  const parsed = Papa.parse<Record<string, unknown>>(text, {
    header: true,
    skipEmptyLines: true,
  });
  // A quote left open swallows the rest of the file into one cell: refuse it
  // rather than preview a shifted table.
  if (parsed.errors.some(({ type }) => type === "Quotes")) {
    throw new Error("The CSV file has an unclosed quote");
  }
  const fields = parsed.meta.fields ?? [];
  if (fields.length === 0 || parsed.data.length === 0) {
    throw new Error("The CSV file has no row");
  }
  const columns = fields.slice(0, PREVIEW_COLUMNS);
  return {
    kind: "csv",
    columns,
    rows: previewOfRecords(parsed.data, columns),
    total: parsed.data.length,
    counts: {},
  };
};

const previewJson = (text: string): ImportPreview => {
  const data: unknown = JSON.parse(text);
  if (data == null || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("The JSON file must be an object");
  }
  const counts: Record<string, number> = {};
  let firstRecords: Record<string, unknown>[] = [];
  for (const entity of JSON_ENTITIES) {
    const list = (data as Record<string, unknown>)[entity];
    if (!Array.isArray(list) || list.length === 0) continue;
    counts[entity] = list.length;
    if (firstRecords.length === 0) {
      firstRecords = list.filter(
        (item): item is Record<string, unknown> =>
          item != null && typeof item === "object" && !Array.isArray(item),
      );
    }
  }
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (total === 0 || firstRecords.length === 0) {
    throw new Error("The JSON file has no record to import");
  }
  const columns = Object.entries(firstRecords[0])
    .filter(([, value]) => isScalar(value))
    .map(([key]) => key)
    .slice(0, PREVIEW_COLUMNS);
  return {
    kind: "json",
    columns,
    rows: previewOfRecords(firstRecords, columns),
    total,
    counts,
  };
};

/**
 * Reads a dropped file and returns what the import page previews. A `.json`
 * file is read as the multi-entity JSON export, anything else as a CSV file.
 * Rejects when the file is empty, unreadable or over MAX_PREVIEW_BYTES.
 */
export const readPreview = async (file: File): Promise<ImportPreview> => {
  if (file.size > MAX_PREVIEW_BYTES) throw new FileTooLargeError(file.name);
  const text = await file.text();
  return file.name.toLowerCase().endsWith(".json")
    ? previewJson(text)
    : previewCsv(text);
};
