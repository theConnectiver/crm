export type DateErrorCode = "invalid_format" | "invalid_date";

export type ParsedDate =
  { ok: true; iso: string } | { ok: false; code: DateErrorCode };

/** Structured reason an import row was refused because of one date cell. */
export class ImportDateError extends Error {
  readonly row: number;
  readonly column: string;
  readonly value: string;
  readonly code: DateErrorCode;

  constructor(row: number, column: string, value: string, code: DateErrorCode) {
    super(`Row ${row}, column ${column}: ${code} "${value}"`);
    this.name = "ImportDateError";
    this.row = row;
    this.column = column;
    this.value = value;
    this.code = code;
  }
}

const isoRegex = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\S.*)?$/;
// Day first, French convention: never month first
const dayFirstRegex = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|\d{4})$/;

// A two-digit year is read in the only century that puts it within the last
// 79 years or the next 20 years; the window makes the reading unique.
const YEARS_AHEAD = 20;

const expandYear = (year: string, now: Date): number => {
  if (year.length === 4) return Number(year);
  const current = now.getUTCFullYear();
  const candidate = Math.floor(current / 100) * 100 + Number(year);
  return candidate > current + YEARS_AHEAD ? candidate - 100 : candidate;
};

const isRealDay = (year: number, month: number, day: number): boolean => {
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCFullYear(year);
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const utcMidnight = (year: number, month: number, day: number): string => {
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date.toISOString();
};

/**
 * Reads an import date cell: ISO (`YYYY-MM-DD`, optionally with a time),
 * or day-first `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY` (two-digit year allowed).
 * Never guesses: anything unreadable or not a real calendar day is an error.
 */
export const parseImportDate = (
  text: string,
  now: Date = new Date(),
): ParsedDate => {
  const value = text.trim();

  const iso = isoRegex.exec(value);
  if (iso) {
    const [, y, m, d] = iso;
    if (!isRealDay(Number(y), Number(m), Number(d))) {
      return { ok: false, code: "invalid_date" };
    }
    if (value.length === 10) {
      return { ok: true, iso: utcMidnight(Number(y), Number(m), Number(d)) };
    }
    const withTime = new Date(value);
    return Number.isNaN(withTime.getTime())
      ? { ok: false, code: "invalid_date" }
      : { ok: true, iso: withTime.toISOString() };
  }

  const dayFirst = dayFirstRegex.exec(value);
  if (dayFirst) {
    const [, d, , m, y] = dayFirst;
    const year = expandYear(y, now);
    return isRealDay(year, Number(m), Number(d))
      ? { ok: true, iso: utcMidnight(year, Number(m), Number(d)) }
      : { ok: false, code: "invalid_date" };
  }

  return { ok: false, code: "invalid_format" };
};
