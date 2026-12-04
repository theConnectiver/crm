// Europe/Paris wall-clock helpers for the appointment detector. The server may
// run in any system time zone, so nothing here reads the local one.

const TZ = "Europe/Paris";
const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
});

export type Wall = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

/** The Paris wall clock at an instant. */
export function parisWall(instant: Date): Wall {
  const out: Record<string, number> = {};
  for (const p of parts.formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    year: out.year!,
    month: out.month!,
    day: out.day!,
    hour: out.hour!,
    minute: out.minute!,
  };
}

/** Offset of Paris from UTC at an instant, in minutes (60 or 120). */
export function parisOffsetMinutes(instant: Date): number {
  const w = parisWall(instant);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  return Math.round(
    (asUtc - Math.floor(instant.getTime() / 60000) * 60000) / 60000,
  );
}

/** The instant of a Paris wall-clock time (the earlier one when it occurs twice). */
export function parisInstant(w: Wall): Date {
  const naive = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);
  for (const offset of [120, 60]) {
    const candidate = new Date(naive - offset * 60000);
    if (parisOffsetMinutes(candidate) === offset) return candidate;
  }
  // A time skipped by the spring clock change: read it with the winter offset.
  return new Date(naive - 60 * 60000);
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** `2026-12-08T14:00:00+01:00` for a Paris wall-clock time. */
export function parisIso(w: Wall): string {
  const offset = parisOffsetMinutes(parisInstant(w));
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
