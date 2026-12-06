import type { DealStage, LabeledValue } from "../types";

export const findDealLabel = (dealStages: DealStage[], dealValue: string) => {
  const dealStage = dealStages.find((stage) => stage.value === dealValue);
  return dealStage?.label;
};

export const formatDealCategories = (
  dealCategories: LabeledValue[],
  categories: string[] | null | undefined,
): string =>
  (categories ?? [])
    .map(
      (value) => dealCategories.find((c) => c.value === value)?.label ?? value,
    )
    .join(", ");

export function getRelativeTimeString(
  dateString: string,
  locale = "en",
): string {
  const date = new Date(dateString);
  date.setHours(0, 0, 0, 0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const diff = date.getTime() - today.getTime();
  const unitDiff = Math.round(diff / (1000 * 60 * 60 * 24));

  // Check if the date is more than one week old
  if (Math.abs(unitDiff) > 7) {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "long",
    }).format(date);
  }

  // Intl.RelativeTimeFormat for dates within the last week
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  return ucFirst(rtf.format(unitDiff, "day"));
}

function ucFirst(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

const isoDateStringRegex = /^\d{4}-\d{2}-\d{2}$/;

export const isISODateString = (value: unknown): value is string =>
  typeof value === "string" && isoDateStringRegex.test(value);

const isoDateTimeRegex =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

/**
 * The calendar day of a closing date, as YYYY-MM-DD, or null when the value is
 * not a date. Accepts a plain YYYY-MM-DD and a full ISO date-time with seconds,
 * milliseconds and a zone ("2030-03-05T00:00:00.000Z"): the day written in the
 * value is kept as is, no time zone shift.
 */
export const toISODateOnly = (value: unknown): string | null => {
  if (isISODateString(value)) return value;
  if (typeof value !== "string") return null;
  return isoDateTimeRegex.exec(value)?.[1] ?? null;
};

// Keep in sync with the deals_expected_closing_date_range check in supabase/schemas/01_tables.sql
const MIN_CLOSING_DATE = "1900-01-01";
const MAX_CLOSING_DATE = "2900-12-31";

/**
 * Form validator for the expected closing date, which is optional: an empty value is valid.
 * YYYY-MM-DD strings with a 4-digit year sort like dates, so string comparison is enough.
 */
export const validateClosingDate = (value: unknown): string | undefined => {
  if (!value) return undefined;
  const day = toISODateOnly(value);
  return day !== null && day >= MIN_CLOSING_DATE && day <= MAX_CLOSING_DATE
    ? undefined
    : "resources.deals.invalid_date";
};

/** Returns null for anything but a YYYY-MM-DD date, which the caller shows as invalid. */
export function formatISODateString(
  dateString: string,
  locale = "en",
): string | null {
  if (!isISODateString(dateString)) {
    return null;
  }
  // Some browsers will consider a date in the format YYYY-MM-DD as UTC, which can cause off-by-one-day issues depending on the user's timezone.
  // To avoid this, we can parse the date components manually and create a date object in the local timezone.
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

/** Amount in the current language, compact ("12 k€"), as the board and the record show it. */
export const formatDealAmount = (
  amount: number,
  currency: string,
  locale = "en",
): string =>
  (amount ?? 0).toLocaleString(locale, {
    notation: "compact",
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumSignificantDigits: 3,
  });

const frenchDateRegex = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;
const digitsDateRegex = /^(\d{2})(\d{2})(\d{4})$/;

/**
 * What the user typed in the closing date field, as the value the form keeps:
 * "05/03/2030" (or "05032030", or "2030-03-05") becomes "2030-03-05", an empty
 * text becomes null, anything else stays as typed so the validator can refuse it.
 */
export const parseClosingDateInput = (text: string): string | null => {
  const typed = text.trim();
  if (typed === "") return null;
  const match = frenchDateRegex.exec(typed) ?? digitsDateRegex.exec(typed);
  if (!match) return typed;
  const [day, month, year] = [match[1], match[2], match[3]].map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return typed;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/** The closing date of the form value as the field shows it: jj/mm/aaaa. */
export const formatClosingDateInput = (value: unknown): string => {
  if (value == null) return "";
  const dateOnly = toISODateOnly(value);
  if (dateOnly === null) return String(value);
  const [year, month, day] = dateOnly.split("-");
  return `${day}/${month}/${year}`;
};

/**
 * True when a YYYY-MM-DD date is before today's date (local time zone). The
 * day itself is not past; anything that is not an ISO date is not past.
 */
export const isPastISODate = (
  value: unknown,
  now: Date = new Date(),
): boolean => {
  if (!isISODateString(value)) return false;
  const today = `${String(now.getFullYear()).padStart(4, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return value < today;
};
