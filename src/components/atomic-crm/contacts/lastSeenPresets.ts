import {
  endOfDay,
  startOfMonth,
  startOfWeek,
  subDays,
  subMonths,
} from "date-fns";

/**
 * Relative boundaries of the "last seen" filter presets. A saved view stores
 * the token, never the resolved date, so it stays relative when recalled.
 * Dates resolve in the user's timezone; the week starts on Monday.
 */
const BOUNDARIES = {
  "@today": (now: Date) => endOfDay(subDays(now, 1)),
  "@this_week": (now: Date) => startOfWeek(now, { weekStartsOn: 1 }),
  "@this_month": (now: Date) => startOfMonth(now),
  "@last_month": (now: Date) => subMonths(startOfMonth(now), 1),
} as const;

export type LastSeenToken = keyof typeof BOUNDARIES;

const LAST_SEEN_KEYS = ["last_seen@gte", "last_seen@lte"];

export const resolveToken = (token: LastSeenToken, now = new Date()): string =>
  BOUNDARIES[token](now).toISOString();

const isToken = (value: unknown): value is LastSeenToken =>
  typeof value === "string" && value in BOUNDARIES;

/** Replace a stored token by the date it means right now; keep anything else. */
export function resolveLastSeen(
  key: string,
  value: unknown,
  now = new Date(),
): unknown {
  return LAST_SEEN_KEYS.includes(key) && isToken(value)
    ? resolveToken(value, now)
    : value;
}

/** Replace a date equal to a current preset boundary by its token. */
export function tokenizeLastSeen(
  key: string,
  value: unknown,
  now = new Date(),
): unknown {
  if (!LAST_SEEN_KEYS.includes(key) || typeof value !== "string") return value;
  const token = (Object.keys(BOUNDARIES) as LastSeenToken[]).find(
    (candidate) => resolveToken(candidate, now) === value,
  );
  return token ?? value;
}

const range = (
  gte: LastSeenToken | undefined,
  lte: LastSeenToken | undefined,
) => ({
  "last_seen@gte": gte ? resolveToken(gte) : undefined,
  "last_seen@lte": lte ? resolveToken(lte) : undefined,
});

/** One definition for the sidebar buttons and the active-filter chips. */
export const getLastSeenPresets = () => [
  {
    label: "resources.contacts.filters.today",
    value: range("@today", undefined),
  },
  {
    label: "resources.contacts.filters.this_week",
    value: range("@this_week", undefined),
  },
  {
    label: "resources.contacts.filters.before_this_week",
    value: range(undefined, "@this_week"),
  },
  {
    label: "resources.contacts.filters.before_this_month",
    value: range(undefined, "@this_month"),
  },
  {
    label: "resources.contacts.filters.before_last_month",
    value: range(undefined, "@last_month"),
  },
];
