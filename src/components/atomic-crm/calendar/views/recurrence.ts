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
  title?: string;
  start: string;
  duration?: string;
  timeZone?: string | null;
  showWithoutTime?: boolean;
  status?: string;
  calendarIds?: Record<string, boolean>;
  recurrenceRules?: RecurrenceRule[] | null;
  recurrenceOverrides?: Record<string, Record<string, unknown>> | null;
};

type RecurrenceRule = {
  frequency?: string;
  interval?: number;
  count?: number;
  until?: string;
  byDay?: { day?: string }[];
  byMonthDay?: number[];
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

/** Naive start of every occurrence, in order, up to `untilNaive`. */
function* naiveStarts(
  start: Fields,
  rule: RecurrenceRule,
  untilNaive: number,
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
  let produced = 0;
  const max = rule.count ?? Infinity;

  for (let step = 0; step < MAX_STEPS; step++) {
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
        const week = addDays(startOfWeek(startKey), step * interval * 7);
        anchor = naiveMs(at(week));
        const wanted = (
          rule.byDay?.length ? rule.byDay : [{ day: DAYS[weekdayOf(startKey)] }]
        )
          .map((d) => DAYS.indexOf(String(d.day)))
          .filter((i) => i >= 0)
          .sort((a, b) => a - b);
        for (const index of wanted) days.push(addDays(week, index));
        break;
      }
      case "monthly": {
        const total = start.y * 12 + (start.m - 1) + step * interval;
        const y = Math.floor(total / 12);
        const m = (total % 12) + 1;
        anchor = naiveMs({ ...start, y, m, d: 1 });
        const wanted = rule.byMonthDay?.length ? rule.byMonthDay : [start.d];
        for (const d of [...wanted].sort((a, b) => a - b)) {
          const real = fromNaiveMs(Date.UTC(y, m - 1, d));
          if (real.m === m && d > 0) days.push(dayKey(real));
        }
        break;
      }
      case "yearly": {
        const y = start.y + step * interval;
        anchor = naiveMs({ ...start, y, d: 1 });
        const real = fromNaiveMs(Date.UTC(y, start.m - 1, start.d));
        if (real.m === start.m) days.push(dayKey(real));
        break;
      }
      default:
        return;
    }
    if (anchor > limit + 40 * 86_400_000) return;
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
  for (const rule of rules) {
    for (const local of naiveStarts(start, rule, untilNaive)) {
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
