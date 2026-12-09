import type { Db } from "../db/open.ts";

// Snooze and pin of a conversation (CAL-4). Per user, keyed by the list's
// conversation key. Times are epoch milliseconds; presets are computed in
// Europe/Paris wall-clock time (DST included), never in the server's zone.

export const TIME_ZONE = "Europe/Paris";

export type SnoozePreset = "later_today" | "tomorrow" | "weekend" | "next_week";
export const SNOOZE_PRESETS: readonly SnoozePreset[] = [
  "later_today",
  "tomorrow",
  "weekend",
  "next_week",
];

export type Prefs = { pinnedAt: number | null; snoozedUntil: number | null };

const MAX_SNOOZE_MS = 366 * 24 * 3_600_000;

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
  weekday: "short",
});

type Wall = {
  y: number;
  m: number;
  d: number;
  h: number;
  dow: number; // 0 = Sunday
};

const DOWS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function wallOf(ms: number): Wall {
  const p = Object.fromEntries(
    partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour),
    dow: DOWS.indexOf(String(p.weekday)),
  };
}

/** The instant whose Paris wall clock reads y-m-d h:00 (d may overflow the month). */
function parisAt(y: number, m: number, d: number, h: number): number {
  const naive = Date.UTC(y, m - 1, d, h);
  // The zone's offset at that instant; one correction handles a DST change.
  let guess = naive;
  for (let i = 0; i < 2; i++) {
    const w = wallOf(guess);
    guess += naive - Date.UTC(w.y, w.m - 1, w.d, w.h);
  }
  return guess;
}

/** The instant a preset names, counted from `now`, in Paris time. */
export function presetTime(preset: SnoozePreset, now: number): number {
  const w = wallOf(now);
  const at = (days: number, hour: number) =>
    parisAt(w.y, w.m, w.d + days, hour);
  switch (preset) {
    case "later_today": {
      const evening = at(0, 18);
      return evening > now + 3_600_000 ? evening : at(1, 9);
    }
    case "tomorrow":
      return at(1, 9);
    case "weekend":
      // The next Saturday at 09:00; on a Saturday, the one a week later (never today).
      return at((6 - w.dow + 7) % 7 || 7, 9);
    case "next_week":
      return at((1 - w.dow + 7) % 7 || 7, 9);
  }
}

type Row = { pinned_at: number | null; snoozed_until: number | null };

export function getPrefs(db: Db, userId: number, key: string): Prefs {
  const r = db
    .prepare(
      "select pinned_at, snoozed_until from conversation_prefs where user_id = ? and conv_key = ?",
    )
    .get(userId, key) as Row | undefined;
  return {
    pinnedAt: r?.pinned_at ?? null,
    snoozedUntil: r?.snoozed_until ?? null,
  };
}

/** Every pref row of one user, by key. */
export function prefsByKey(db: Db, userId: number): Map<string, Prefs> {
  const rows = db
    .prepare(
      "select conv_key, pinned_at, snoozed_until from conversation_prefs where user_id = ?",
    )
    .all(userId) as (Row & { conv_key: string })[];
  return new Map(
    rows.map((r) => [
      r.conv_key,
      { pinnedAt: r.pinned_at, snoozedUntil: r.snoozed_until },
    ]),
  );
}

function save(
  db: Db,
  userId: number,
  key: string,
  patch: Partial<Prefs>,
  now: number,
): Prefs {
  const next = { ...getPrefs(db, userId, key), ...patch };
  if (next.pinnedAt === null && next.snoozedUntil === null) {
    db.prepare(
      "delete from conversation_prefs where user_id = ? and conv_key = ?",
    ).run(userId, key);
  } else {
    db.prepare(
      `insert into conversation_prefs (user_id, conv_key, pinned_at, snoozed_until, updated_at)
       values (?, ?, ?, ?, ?)
       on conflict (user_id, conv_key) do update set
         pinned_at = excluded.pinned_at,
         snoozed_until = excluded.snoozed_until,
         updated_at = excluded.updated_at`,
    ).run(userId, key, next.pinnedAt, next.snoozedUntil, now);
  }
  return next;
}

/** Snooze until a preset or an instant; RangeError when the instant is not in (now, now + 1 year]. */
export function snooze(
  db: Db,
  userId: number,
  key: string,
  when: { preset: SnoozePreset } | { until: number },
  now: number = Date.now(),
): Prefs {
  const until =
    "preset" in when ? presetTime(when.preset, now) : Math.trunc(when.until);
  if (!(until > now) || until > now + MAX_SNOOZE_MS)
    throw new RangeError("until");
  return save(db, userId, key, { snoozedUntil: until }, now);
}

export const unsnooze = (db: Db, userId: number, key: string): Prefs =>
  save(db, userId, key, { snoozedUntil: null }, Date.now());

export const pin = (
  db: Db,
  userId: number,
  key: string,
  now: number = Date.now(),
): Prefs => save(db, userId, key, { pinnedAt: now }, now);

export const unpin = (db: Db, userId: number, key: string): Prefs =>
  save(db, userId, key, { pinnedAt: null }, Date.now());
