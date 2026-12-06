import {
  addDays,
  dayKey,
  durationMs,
  formatLocal,
  fromNaiveMs,
  instantAt,
  naiveMs,
  parseDayKey,
  parseLocal,
  startOfWeek,
  weekdayOf,
  type Fields,
} from "./zonedTime";

/** A JSCalendar event as the CRM server returns it. */
export type CalendarEvent = {
  id: string;
  /** iCalendar UID: the key of an event the CRM created (appointments). */
  uid?: string;
  title?: string;
  start: string;
  duration?: string;
  timeZone?: string | null;
  showWithoutTime?: boolean;
  status?: string;
  calendarIds?: Record<string, boolean>;
  recurrenceRules?: RecurrenceRule[] | null;
  recurrenceOverrides?: Record<string, Record<string, unknown>> | null;
  /** JSCalendar participants, by id: who is invited and what each answered. */
  participants?: Record<string, EventParticipant> | null;
};

export type EventParticipant = {
  name?: string;
  email?: string;
  roles?: Record<string, boolean>;
  participationStatus?: string;
  sendTo?: { imip?: string };
};

type RecurrenceRule = {
  frequency?: string;
  interval?: number;
  count?: number;
  until?: string;
  byDay?: { day?: string; nthOfPeriod?: number }[];
  byMonthDay?: number[];
  bySetPosition?: number[];
};

/** One shown occurrence of an event. Times are instants (ms since epoch). */
export type Occurrence = {
  key: string;
  eventId: string;
  calendarId: string;
  title: string;
  startMs: number;
  endMs: number;
  /** All-day: the day is the wall-clock date, whatever the display zone. */
  allDay: boolean;
  status: string;
};

const DAYS = ["mo", "tu", "we", "th", "fr", "sa", "su"];
const MAX_STEPS = 5000;

const DAY_MS = 86_400_000;

/** Rule parts this expander understands, per frequency. */
const SUPPORTED_PARTS: Record<string, string[]> = {
  daily: [],
  weekly: ["byDay"],
  monthly: ["byDay", "byMonthDay", "bySetPosition"],
  yearly: ["byDay", "bySetPosition"],
};
const IGNORED_PARTS = [
  "@type",
  "frequency",
  "interval",
  "count",
  "until",
  "firstDayOfWeek",
];

/** True when every part of the rule is one the expander handles. */
function isSupported(rule: RecurrenceRule): boolean {
  const allowed = SUPPORTED_PARTS[rule.frequency ?? ""];
  if (!allowed) return false;
  const used = Object.entries(rule as Record<string, unknown>).filter(
    ([name, value]) =>
      !IGNORED_PARTS.includes(name) &&
      value != null &&
      !(Array.isArray(value) && value.length === 0),
  );
  if (used.some(([name]) => !allowed.includes(name))) return false;
  const first = (rule as { firstDayOfWeek?: string }).firstDayOfWeek;
  if (first && first !== "mo" && rule.frequency === "weekly") return false;
  // An n-th weekday only means something in a month or a year.
  if (
    rule.frequency === "weekly" &&
    rule.byDay?.some((entry) => entry.nthOfPeriod)
  )
    return false;
  return true;
}

/** Days of a month (or of a whole year when `month` is null), as day keys. */
function periodKeys(year: number, month: number | null): string[] {
  const first = Date.UTC(year, month === null ? 0 : month - 1, 1);
  const last =
    month === null ? Date.UTC(year, 11, 31) : Date.UTC(year, month, 0);
  const keys: string[] = [];
  for (let ms = first; ms <= last; ms += DAY_MS)
    keys.push(dayKey(fromNaiveMs(ms)));
  return keys;
}

const pick = <T>(list: T[], position: number): T | undefined =>
  position > 0 ? list[position - 1] : list[list.length + position];

/**
 * Days of one month (or year) that a monthly or yearly rule selects: weekdays
 * with their n-th (positive or negative), month days (negative counts from
 * the end), then `bySetPosition` over the sorted set.
 */
function periodDays(
  year: number,
  month: number | null,
  rule: RecurrenceRule,
  fallback: string | null,
): string[] {
  const all = periodKeys(year, month);
  let chosen: string[];
  if (rule.byDay?.length) {
    const found = new Set<string>();
    for (const entry of rule.byDay) {
      const weekday = DAYS.indexOf(String(entry.day));
      if (weekday < 0) continue;
      const same = all.filter((key) => weekdayOf(key) === weekday);
      if (entry.nthOfPeriod) {
        const one = pick(same, entry.nthOfPeriod);
        if (one) found.add(one);
      } else same.forEach((key) => found.add(key));
    }
    chosen = [...found];
    if (rule.byMonthDay?.length) {
      const wanted = new Set(
        rule.byMonthDay.map((d) => pick(all, d)).filter(Boolean),
      );
      chosen = chosen.filter((key) => wanted.has(key));
    }
  } else if (rule.byMonthDay?.length) {
    chosen = rule.byMonthDay
      .filter((d) => d !== 0)
      .map((d) => pick(all, d))
      .filter((key): key is string => Boolean(key));
  } else {
    chosen = fallback && all.includes(fallback) ? [fallback] : [];
  }
  chosen = [...new Set(chosen)].sort();
  if (rule.bySetPosition?.length) {
    chosen = [
      ...new Set(
        rule.bySetPosition
          .filter((p) => p !== 0)
          .map((p) => pick(chosen, p))
          .filter((key): key is string => Boolean(key)),
      ),
    ].sort();
  }
  return chosen;
}

/**
 * Naive start of every occurrence, in order, up to `untilNaive`. Daily and
 * weekly series jump straight to the first step near `fromNaive`, counting the
 * occurrences they skip so `count` stays exact. A rule with a part we do not
 * handle yields the start alone, never a wrong date.
 */
function* naiveStarts(
  start: Fields,
  rule: RecurrenceRule,
  untilNaive: number,
  fromNaive: number,
): Generator<Fields> {
  const interval = Math.max(1, rule.interval ?? 1);
  const limit = Math.min(
    untilNaive,
    rule.until ? naiveMs(parseLocal(rule.until) ?? start) : Infinity,
  );
  const startKey = dayKey(start);
  const at = (key: string): Fields => ({
    ...parseDayKey(key),
    h: start.h,
    mi: start.mi,
    s: start.s,
  });
  if (!isSupported(rule)) {
    yield start;
    return;
  }
  let produced = 0;
  const max = rule.count ?? Infinity;
  const dayNumber = (key: string) => naiveMs(parseDayKey(key)) / DAY_MS;
  const fromDay = Math.floor(fromNaive / DAY_MS);
  const wanted = Array.from(
    new Set(
      (rule.byDay?.length ? rule.byDay : [{ day: DAYS[weekdayOf(startKey)] }])
        .map((d) => DAYS.indexOf(String(d.day)))
        .filter((i) => i >= 0),
    ),
  ).sort((a, b) => a - b);
  const weekDays = (step: number) => {
    const week = addDays(startOfWeek(startKey), step * interval * 7);
    return { week, days: wanted.map((index) => addDays(week, index)) };
  };

  let first = 0;
  if (rule.frequency === "daily") {
    first = Math.max(
      0,
      Math.floor((fromDay - dayNumber(startKey)) / interval) - 1,
    );
    produced = first;
  } else if (rule.frequency === "weekly") {
    const gap = fromDay - dayNumber(startOfWeek(startKey));
    first = Math.max(0, Math.floor(gap / (7 * interval)) - 1);
    if (first > 0) {
      const inFirstWeek = weekDays(0).days.filter(
        (key) => naiveMs(at(key)) >= naiveMs(start),
      ).length;
      produced = inFirstWeek + (first - 1) * wanted.length;
    }
  }

  for (let step = first; step < first + MAX_STEPS; step++) {
    const days: string[] = [];
    let anchor: number;
    switch (rule.frequency) {
      case "daily": {
        const key = addDays(startKey, step * interval);
        anchor = naiveMs(at(key));
        days.push(key);
        break;
      }
      case "weekly": {
        const { week, days: inWeek } = weekDays(step);
        anchor = naiveMs(at(week));
        days.push(...inWeek);
        break;
      }
      case "monthly": {
        const total = start.y * 12 + (start.m - 1) + step * interval;
        const y = Math.floor(total / 12);
        const m = (total % 12) + 1;
        anchor = naiveMs({ ...start, y, m, d: 1 });
        days.push(...periodDays(y, m, rule, dayKey({ y, m, d: start.d })));
        break;
      }
      case "yearly": {
        const y = start.y + step * interval;
        anchor = naiveMs({ ...start, y, m: 1, d: 1 });
        const inMonthOnly = !rule.byDay?.length;
        days.push(
          ...periodDays(
            y,
            inMonthOnly ? start.m : null,
            rule,
            dayKey({ y, m: start.m, d: start.d }),
          ),
        );
        break;
      }
      default:
        return;
    }
    if (anchor > limit + 40 * DAY_MS) return;
    for (const key of days) {
      const f = at(key);
      if (naiveMs(f) < naiveMs(start)) continue;
      if (naiveMs(f) > limit || produced >= max) return;
      produced++;
      yield f;
    }
  }
}

/**
 * Occurrences of an event that touch `[fromMs, toMs)`. Recurrence is worked out
 * on the event's own wall clock (its time zone, or the viewer's for a floating
 * event), then turned into instants, so a weekly 09:00 stays at 09:00 across
 * daylight-saving changes.
 */
export function expandEvent(
  event: CalendarEvent,
  fromMs: number,
  toMs: number,
  viewerZone: string,
): Occurrence[] {
  const start = parseLocal(event.start);
  if (!start) return [];
  const allDay = event.showWithoutTime === true;
  const zone = allDay ? "UTC" : (event.timeZone ?? viewerZone);
  const calendarId =
    Object.keys(event.calendarIds ?? {}).find((id) => event.calendarIds![id]) ??
    "";
  const overrides = event.recurrenceOverrides ?? {};
  const baseDuration = durationMs(event.duration);

  const make = (local: Fields, patch: Record<string, unknown> = {}) => {
    const patched =
      typeof patch.start === "string" ? parseLocal(patch.start) : null;
    const begin = instantAt(patched ?? local, zone);
    const length =
      typeof patch.duration === "string"
        ? durationMs(patch.duration)
        : baseDuration;
    return {
      key: `${event.id}@${formatLocal(local)}`,
      eventId: event.id,
      calendarId,
      title:
        typeof patch.title === "string" ? patch.title : (event.title ?? ""),
      startMs: begin,
      endMs: begin + (allDay && length === 0 ? 86_400_000 : length),
      allDay,
      status: event.status ?? "confirmed",
    } satisfies Occurrence;
  };
  const touches = (o: Occurrence) =>
    o.endMs > fromMs && o.startMs < toMs
      ? true
      : o.startMs === o.endMs && o.startMs >= fromMs && o.startMs < toMs;

  const rules = event.recurrenceRules ?? [];
  if (rules.length === 0) {
    const only = make(start);
    return touches(only) ? [only] : [];
  }
  const seen = new Set<string>();
  const found: Occurrence[] = [];
  // Slack of two days covers any zone difference between event and viewer.
  const untilNaive = toMs + 2 * 86_400_000;
  // An override may move an occurrence into the window, so then skip nothing.
  const movesStart = Object.values(overrides).some(
    (patch) => typeof patch?.start === "string",
  );
  const fromNaive = movesStart
    ? -Infinity
    : fromMs - 2 * 86_400_000 - baseDuration;
  for (const rule of rules) {
    for (const local of naiveStarts(start, rule, untilNaive, fromNaive)) {
      const id = formatLocal(local);
      if (seen.has(id)) continue;
      seen.add(id);
      const override = overrides[id];
      if (override?.excluded === true) continue;
      const occurrence = make(local, override);
      if (touches(occurrence)) found.push(occurrence);
    }
  }
  return found.sort((a, b) => a.startMs - b.startMs);
}
