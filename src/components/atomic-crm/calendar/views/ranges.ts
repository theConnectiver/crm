import { addDays, naiveMs, parseDayKey, startOfWeek } from "./zonedTime";

/** The six-week grid of the month view; `first` is the 1st of the anchor's month. */
export const monthRange = (anchor: string) => {
  const first = `${anchor.slice(0, 8)}01`;
  const from = startOfWeek(first);
  return { first, from, to: addDays(from, 42) };
};

/** The anchor's month; `to` is exclusive. */
export const listRange = (anchor: string) => {
  const from = `${anchor.slice(0, 8)}01`;
  const next = new Date(naiveMs(parseDayKey(from)));
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: next.toISOString().slice(0, 10) };
};

export const weekRange = (anchor: string) => {
  const from = startOfWeek(anchor);
  return { from, to: addDays(from, 7) };
};

export const dayRange = (anchor: string) => ({
  from: anchor,
  to: addDays(anchor, 1),
});
