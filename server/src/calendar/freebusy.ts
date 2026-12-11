// Free/busy of one account's own calendars: JSCalendar events (single,
// all-day, recurring) turned into merged busy slots in UTC. Pure functions
// plus `readBusy`, which reads through a client bound to an authorized actor.
//
// Recurrence: daily, weekly (byDay), monthly (day of the start) and yearly
// rules with interval, count, until, and overrides that exclude or move an
// occurrence. Other rule parts are ignored (the event is then expanded on
// its start pattern only).

import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import {
  listCalendars,
  listEvents,
  type Calendar,
  type CalendarEvent,
} from "./jmap.ts";

export const DEFAULT_ZONE = "Europe/Paris";
export type BusySlot = { start: string; end: string };

const MINUTE = 60_000;
const DAY = 86_400_000;
const PAGE = 200;
const MAX_EVENTS = 2_000;
const MAX_OCCURRENCES = 5_000;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const zoneParts = new Map<string, Intl.DateTimeFormat>();
function offsetMs(zone: string, utcMs: number): number {
  let f = zoneParts.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    zoneParts.set(zone, f);
  }
  const p = Object.fromEntries(
    f.formatToParts(utcMs).map((x) => [x.type, Number(x.value)]),
  );
  const asUtc = Date.UTC(
    p.year!,
    p.month! - 1,
    p.day!,
    p.hour!,
    p.minute!,
    p.second!,
  );
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Wall-clock time (as if it were UTC, in ms) in `zone` to the real instant. */
export function wallToUtc(wallMs: number, zone: string): number {
  const first = wallMs - offsetMs(zone, wallMs);
  return wallMs - offsetMs(zone, first);
}

const wallOf = (local: string): number => Date.parse(`${local}Z`);

/** ISO 8601 duration (P1D, PT1H30M, P1W) in ms; 0 when not understood. */
export function durationMs(value: unknown): number {
  const m =
    typeof value === "string"
      ? /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
          value,
        )
      : null;
  if (!m) return 0;
  const n = (i: number) => Number(m[i] ?? 0);
  return (
    n(1) * 7 * DAY +
    n(2) * DAY +
    n(3) * 60 * MINUTE +
    n(4) * MINUTE +
    n(5) * 1000
  );
}

const WEEKDAYS = ["su", "mo", "tu", "we", "th", "fr", "sa"];

/** Starts (wall ms) of a recurring event that begin before `limitWall`. */
function occurrenceWalls(
  startWall: number,
  rule: Json,
  limitWall: number,
): number[] {
  const freq = rule.frequency;
  const interval =
    typeof rule.interval === "number" && rule.interval > 0 ? rule.interval : 1;
  const count = typeof rule.count === "number" ? rule.count : Infinity;
  const until =
    typeof rule.until === "string"
      ? wallOf(rule.until.replace(/Z$/, ""))
      : Infinity;
  const stop = Math.min(limitWall, until + 1);
  const start = new Date(startWall);
  const timeOfDay = startWall - Math.floor(startWall / DAY) * DAY;
  const out: number[] = [];
  const push = (wall: number): boolean => {
    if (wall >= stop || out.length >= count || out.length >= MAX_OCCURRENCES)
      return false;
    if (wall >= startWall) out.push(wall);
    return true;
  };
  const days = Array.isArray(rule.byDay)
    ? rule.byDay
        .map((d) => (isObject(d) ? WEEKDAYS.indexOf(String(d.day)) : -1))
        .filter((d) => d >= 0)
    : [];

  if (freq === "daily") {
    for (let i = 0; push(startWall + i * interval * DAY); i++);
  } else if (freq === "weekly") {
    const weekdays = days.length > 0 ? [...days].sort() : [start.getUTCDay()];
    const weekStart = startWall - start.getUTCDay() * DAY - timeOfDay;
    outer: for (let w = 0; ; w++) {
      for (const d of weekdays) {
        const wall = weekStart + (w * interval * 7 + d) * DAY + timeOfDay;
        if (wall < startWall) continue;
        if (!push(wall)) break outer;
      }
    }
  } else if (freq === "monthly" || freq === "yearly") {
    const step = freq === "monthly" ? interval : interval * 12;
    for (let i = 0; ; i++) {
      const month = start.getUTCMonth() + i * step;
      const wall = Date.UTC(
        start.getUTCFullYear(),
        month,
        start.getUTCDate(),
        start.getUTCHours(),
        start.getUTCMinutes(),
        start.getUTCSeconds(),
      );
      // A day that does not exist in that month (31st) skips the month.
      const expected = ((month % 12) + 12) % 12;
      if (new Date(wall).getUTCMonth() !== expected) {
        if (wall >= stop || i > MAX_OCCURRENCES) break;
        continue;
      }
      if (!push(wall)) break;
    }
  } else {
    push(startWall);
  }
  return out;
}

/** Busy intervals [startMs, endMs) of one event that touch [fromMs, toMs). */
export function eventIntervals(
  event: CalendarEvent,
  fromMs: number,
  toMs: number,
  defaultZone = DEFAULT_ZONE,
): [number, number][] {
  if (event.freeBusyStatus === "free" || event.status === "cancelled")
    return [];
  if (typeof event.start !== "string") return [];
  const zone =
    event.showWithoutTime === true
      ? defaultZone
      : typeof event.timeZone === "string"
        ? event.timeZone
        : defaultZone;
  const startWall = wallOf(event.start);
  if (Number.isNaN(startWall)) return [];
  const length = durationMs(event.duration);
  const rule = Array.isArray(event.recurrenceRules)
    ? event.recurrenceRules.find(isObject)
    : undefined;
  const overrides = isObject(event.recurrenceOverrides)
    ? event.recurrenceOverrides
    : {};
  // Wall-clock upper bound: the window end plus the largest zone offset.
  const limitWall = toMs + DAY;
  const walls = rule
    ? occurrenceWalls(startWall, rule, limitWall)
    : [startWall];
  const out: [number, number][] = [];
  for (const wall of walls) {
    const key = new Date(wall).toISOString().slice(0, 19);
    const override = overrides[key];
    let start = wall;
    let len = length;
    if (isObject(override)) {
      if (override.excluded === true || override.freeBusyStatus === "free")
        continue;
      if (typeof override.start === "string") start = wallOf(override.start);
      if (override.duration !== undefined) len = durationMs(override.duration);
    }
    const s = wallToUtc(start, zone);
    const e = s + len;
    if (e > fromMs && s < toMs) out.push([s, e]);
  }
  return out;
}

/** Sort, clip to the window and merge overlapping or touching intervals. */
export function mergeBusy(
  intervals: [number, number][],
  fromMs: number,
  toMs: number,
): BusySlot[] {
  const sorted = intervals
    .map(([s, e]): [number, number] => [Math.max(s, fromMs), Math.min(e, toMs)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged.map(([s, e]) => ({
    start: new Date(s).toISOString(),
    end: new Date(e).toISOString(),
  }));
}

/**
 * Calendars the account owns. A calendar another account shares into this one
 * (subscribed, or carrying an owner other than the account) is foreign.
 */
export function ownCalendars(
  calendars: Calendar[],
  accountId: string,
): Calendar[] {
  return calendars.filter((c) => {
    if (c.isSubscribed === false) return false;
    for (const key of ["accountId", "ownerAccountId", "ownerId"]) {
      const owner = c[key];
      if (typeof owner === "string" && owner !== accountId) return false;
    }
    return c.isShared !== true;
  });
}

/** Busy slots of the account's own calendars over [from, to). */
export async function readBusy(
  admin: StalwartAdminClient,
  accountId: string,
  window: { from: string; to: string },
  zone = DEFAULT_ZONE,
): Promise<BusySlot[]> {
  const fromMs = Date.parse(window.from);
  const toMs = Date.parse(window.to);
  const owned = new Set(
    ownCalendars(await listCalendars(admin, accountId), accountId).map(
      (c) => c.id,
    ),
  );
  const intervals: [number, number][] = [];
  let seen = 0;
  for (let position = 0; seen < MAX_EVENTS; position += PAGE) {
    // No `after`: a recurring series starts long before the window.
    const page = await listEvents(admin, accountId, {
      before: window.to,
      position,
      limit: PAGE,
    });
    for (const event of page.events) {
      const ids = isObject(event.calendarIds) ? event.calendarIds : {};
      if (!Object.keys(ids).some((id) => ids[id] && owned.has(id))) continue;
      intervals.push(...eventIntervals(event, fromMs, toMs, zone));
    }
    seen += page.events.length;
    if (page.events.length === 0 || position + PAGE >= page.total) break;
  }
  return mergeBusy(intervals, fromMs, toMs);
}
