import type { LabeledValue } from "../types";
import { parseImportDate } from "./parseDate";
import type { ImportCell } from "./types";

/** Trimmed cell content, or undefined when the cell is empty. */
export const toText = (cell: ImportCell): string | undefined => {
  if (cell == null) return undefined;
  const text = String(cell).trim();
  return text === "" ? undefined : text;
};

/** Cell content as a number, or undefined when it is empty or not numeric. */
export const toNumber = (cell: ImportCell): number | undefined => {
  const text = toText(cell);
  if (text === undefined) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

/**
 * Cell content as a whole number, for the integer columns of the database: an
 * amount of `4500.50` would make PostgREST reject the whole row with
 * `invalid input syntax for type bigint`.
 */
export const toInteger = (cell: ImportCell): number | undefined => {
  const value = toNumber(cell);
  return value === undefined ? undefined : Math.round(value);
};

/**
 * Cell content as an ISO 8601 date at UTC midnight (see `parseImportDate` for the
 * accepted formats), or undefined when it is empty or unreadable.
 * Never goes through `new Date(text)`, which reads `09/10/2026` month first.
 */
export const toIsoDate = (cell: ImportCell): string | undefined => {
  const text = toText(cell);
  if (text === undefined) return undefined;
  const parsed = parseImportDate(text);
  return parsed.ok ? parsed.iso : undefined;
};

/**
 * Cell content matched against configured options, so a CSV may carry either the
 * stored value ("proposal-sent") or the label users see ("Proposal Sent").
 * Returns undefined when the cell is empty or matches no option.
 */
export const toConfiguredValue = (
  cell: ImportCell,
  options: LabeledValue[],
): string | undefined => {
  const text = toText(cell)?.toLowerCase();
  if (text === undefined) return undefined;
  return options.find(
    (option) =>
      option.value.toLowerCase() === text ||
      option.label.toLowerCase() === text,
  )?.value;
};

/**
 * Cell holding several configured options separated by "," or ";" (the
 * separator the CSV export uses for arrays). Unknown entries are dropped.
 */
export const toConfiguredValues = (
  cell: ImportCell,
  options: LabeledValue[],
): string[] =>
  (toText(cell)?.split(/[,;]/) ?? [])
    .map((entry) => toConfiguredValue(entry, options))
    .filter((value): value is string => value !== undefined);
