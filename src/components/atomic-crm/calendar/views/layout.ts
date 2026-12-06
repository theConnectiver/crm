import type { Occurrence } from "./recurrence";
import { addDays, dayKey, fieldsIn } from "./zonedTime";

export type Segment = {
  occ: Occurrence;
  /** Minutes from midnight of the day shown, 0 to 1440. */
  startMin: number;
  endMin: number;
  lane: number;
  lanes: number;
};

const MIN_SHOWN = 30;

/** Day of an instant: all-day events keep their wall-clock date in every zone. */
const dayParts = (occ: Occurrence, ms: number, zone: string) =>
  fieldsIn(ms, occ.allDay ? "UTC" : zone);

/** Every day (`YYYY-MM-DD`) an occurrence touches, in the display zone. */
export function daysOf(occ: Occurrence, zone: string): string[] {
  const first = dayKey(dayParts(occ, occ.startMs, zone));
  const last = dayKey(
    dayParts(occ, Math.max(occ.startMs, occ.endMs - 1), zone),
  );
  const days: string[] = [];
  for (let day = first; day <= last && days.length < 400;) {
    days.push(day);
    day = addDays(day, 1);
  }
  return days;
}

const minutes = (f: { h: number; mi: number }) => f.h * 60 + f.mi;

/** Minutes from midnight of an instant, in the display zone. */
export const nowMinutes = (ms: number, zone: string): number =>
  minutes(fieldsIn(ms, zone));

/** Where a view with no timed event and no current day opens: 08:00. */
const DEFAULT_OPEN_MIN = 8 * 60;

/**
 * The minute the hour grid opens on: the current time when the view holds
 * today, else the earliest timed event of the view, else 08:00.
 */
export function openingMinute(
  days: string[],
  byDay: Map<string, Segment[]>,
  today: string,
  nowMin: number,
): number {
  if (days.includes(today)) return nowMin;
  const starts = days.flatMap((day) =>
    (byDay.get(day) ?? []).filter((s) => !s.occ.allDay).map((s) => s.startMin),
  );
  return starts.length > 0 ? Math.min(...starts) : DEFAULT_OPEN_MIN;
}

/** Occurrences cut into the days they cover; side-by-side lanes for overlaps. */
export function segmentsByDay(
  occurrences: Occurrence[],
  zone: string,
): Map<string, Segment[]> {
  const byDay = new Map<string, Segment[]>();
  for (const occ of occurrences) {
    const days = daysOf(occ, zone);
    days.forEach((day, index) => {
      const first = index === 0;
      const last = index === days.length - 1;
      const startMin =
        occ.allDay || !first ? 0 : minutes(fieldsIn(occ.startMs, zone));
      let endMin =
        occ.allDay || !last
          ? 1440
          : minutes(fieldsIn(Math.max(occ.startMs, occ.endMs), zone));
      if (!occ.allDay && last && endMin - startMin < MIN_SHOWN) {
        endMin = Math.min(1440, startMin + MIN_SHOWN);
      }
      const list = byDay.get(day) ?? [];
      list.push({ occ, startMin, endMin, lane: 0, lanes: 1 });
      byDay.set(day, list);
    });
  }
  for (const [day, list] of byDay) {
    list.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    byDay.set(day, assignLanes(list));
  }
  return byDay;
}

/** Greedy lanes inside each cluster of overlapping segments. */
function assignLanes(list: Segment[]): Segment[] {
  const timed = list.filter((s) => !s.occ.allDay);
  const allDay = list.filter((s) => s.occ.allDay);
  let cluster: Segment[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const close = () => {
    for (const s of cluster) s.lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const s of timed) {
    if (s.startMin >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= s.startMin);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = s.endMin;
    s.lane = lane;
    cluster.push(s);
    clusterEnd = Math.max(clusterEnd, s.endMin);
  }
  close();
  return [...allDay, ...timed];
}
