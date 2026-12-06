import type { CalendarEvent } from "./recurrence";
import { fieldsIn, formatLocal, instantAt, parseDayKey } from "./zonedTime";

/** The time grid snaps to quarter hours. */
export const SNAP_MIN = 15;
/** A resized event keeps at least one snap step. */
export const MIN_DURATION_MIN = SNAP_MIN;
const DAY_MIN = 1440;
/** A mouse drag starts once the pointer moved more than this many pixels. */
export const DRAG_THRESHOLD_PX = 4;
/** A finger drag starts after a press this long (ms)... */
export const LONG_PRESS_MS = 450;
/** ...if the finger moved no more than this many pixels meanwhile (else the page scrolls). */
export const LONG_PRESS_SLOP_PX = 8;

const two = (n: number) => String(n).padStart(2, "0");

/** Nearest multiple of `step` (never negative zero). */
export const snapMinutes = (minutes: number, step = SNAP_MIN): number =>
  Math.round(minutes / step) * step || 0;

/** A vertical distance in pixels as minutes of a grid of `hourPx` per hour. */
export const minutesFromPixels = (pixels: number, hourPx: number): number =>
  (pixels / hourPx) * 60;

/** True when two screen points are more than `pixels` apart. */
export const movedBeyond = (
  from: { x: number; y: number },
  to: { x: number; y: number },
  pixels: number,
): boolean => Math.hypot(to.x - from.x, to.y - from.y) > pixels;

/** A range moved by `deltaMin`, same length, kept inside the day (0 to 1440). */
export const moveRange = (
  range: { startMin: number; durationMin: number },
  deltaMin: number,
): { startMin: number; endMin: number } => {
  const startMin = Math.min(
    DAY_MIN - range.durationMin,
    Math.max(0, range.startMin + deltaMin),
  );
  return { startMin, endMin: startMin + range.durationMin };
};

/** A range whose end moved by `deltaMin`: at least one step long, at most to midnight. */
export const resizeRange = (
  range: { startMin: number; endMin: number },
  deltaMin: number,
): { startMin: number; endMin: number } => ({
  startMin: range.startMin,
  endMin: Math.min(
    DAY_MIN,
    Math.max(range.startMin + MIN_DURATION_MIN, range.endMin + deltaMin),
  ),
});

/** A range dragged over an empty grid with no length gets this length (a long press without moving). */
export const DEFAULT_CREATE_MIN = 60;

/**
 * The range dragged from minute `fromMin` to minute `toMin` of one day: both
 * ends snapped to quarter hours and kept inside the day, in order whichever
 * way it was dragged. A range with no length starts where it was pressed and
 * lasts DEFAULT_CREATE_MIN (shifted up so that it ends at midnight at the latest).
 */
export const createRange = (
  fromMin: number,
  toMin: number,
): { startMin: number; endMin: number } => {
  const clamp = (minute: number) =>
    Math.min(DAY_MIN, Math.max(0, snapMinutes(minute)));
  const a = clamp(fromMin);
  const b = clamp(toMin);
  const startMin = Math.min(a, b);
  const endMin = Math.max(a, b);
  if (endMin > startMin) return { startMin, endMin };
  const start = Math.min(startMin, DAY_MIN - DEFAULT_CREATE_MIN);
  return { startMin: start, endMin: start + DEFAULT_CREATE_MIN };
};

/** The instant at which `zone`'s clock shows `minute` (0 to 1440) of the day `YYYY-MM-DD`. */
export const toInstant = (day: string, minute: number, zone: string): number =>
  instantAt(
    { ...parseDayKey(day), h: Math.floor(minute / 60), mi: minute % 60 },
    zone,
  );

/** `2026-12-07T09:00:00Z`, the UTC form the appointments API takes. */
export const isoOf = (ms: number): string =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** `09:15`: clock text of a minute of the day (1440 reads 00:00). */
export const clockText = (minute: number): string =>
  `${two(Math.floor(minute / 60) % 24)}:${two(minute % 60)}`;

/** ISO 8601 duration of a length in ms: `PT1H30M`. */
export const durationText = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${s || (!h && !m) ? `${s}S` : ""}`;
};

/**
 * The `start` (local to the event's own zone, else the viewer's) and
 * `duration` fields of an event that now runs from `startMs` to `endMs`.
 */
export const timesOf = (
  event: Pick<CalendarEvent, "timeZone">,
  startMs: number,
  endMs: number,
  viewerZone: string,
): Pick<CalendarEvent, "start" | "duration"> => ({
  start: formatLocal(fieldsIn(startMs, event.timeZone ?? viewerZone)),
  duration: durationText(endMs - startMs),
});
