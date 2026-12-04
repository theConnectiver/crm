// Wall-clock <-> instant conversion for one IANA zone, independent of the
// device zone.
//
// DST policy (Europe/Paris, but valid for any zone):
// - Spring forward (e.g. 2027-03-28, 02:00 -> 03:00): the hours inside the gap
//   do not exist. `wallTimeExists` reports it and the picker disables those
//   hours. A wall time that still lands in the gap (a quick chip keeping
//   02:30 onto that day) is moved forward by the gap length (03:30).
// - Fall back (e.g. 2026-10-25, 03:00 -> 02:00): the hour 02:xx happens twice.
//   An ambiguous wall time resolves to the FIRST occurrence (summer time).
//   The second occurrence can only come from an existing instant, which is
//   displayed as read.

export type Parts = { y: number; m: number; d: number; h: number; min: number };

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string) {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    partsFormatters.set(timeZone, f);
  }
  return f;
}

export function instantToParts(ms: number, timeZone: string): Parts {
  const get: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(ms)) {
    if (p.type !== "literal") get[p.type] = Number(p.value);
  }
  return {
    y: get.year,
    m: get.month,
    d: get.day,
    h: get.hour,
    min: get.minute,
  };
}

const DAY_MS = 86_400_000;
const asUtc = (p: Parts) => Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
/** Offset of the zone at an instant, in ms (wall clock minus UTC). */
const offsetAt = (ms: number, timeZone: string) =>
  asUtc(instantToParts(ms, timeZone)) - ms;

function candidates(p: Parts, timeZone: string) {
  const wall = asUtc(p);
  const offsets = new Set([
    offsetAt(wall - DAY_MS, timeZone),
    offsetAt(wall + DAY_MS, timeZone),
  ]);
  const valid = [...offsets]
    .map((o) => wall - o)
    .filter((t) => asUtc(instantToParts(t, timeZone)) === wall)
    .sort((a, b) => a - b);
  return { wall, offsets: [...offsets], valid };
}

/** False when the wall time falls in a spring-forward gap. */
export function wallTimeExists(p: Parts, timeZone: string): boolean {
  return candidates(p, timeZone).valid.length > 0;
}

/** Wall time to instant, applying the DST policy above. */
export function partsToInstant(p: Parts, timeZone: string): number {
  const { wall, offsets, valid } = candidates(p, timeZone);
  if (valid.length > 0) return valid[0];
  // In a gap: apply the offset in force before it (the smaller one).
  return wall - Math.min(...offsets);
}
