import {
  appointmentPrefill,
  type PrefillCandidate,
  type PrefillMessage,
} from "./appointmentPrefill";
import type { AppointmentInput } from "./appointmentsApi";
import {
  addDays,
  dayKey,
  fieldsIn,
  instantAt,
  parseDayKey,
} from "../views/zonedTime";

/** Hour of the event when a mail is dropped on a whole day (month cell, day header, tray). */
export const DEFAULT_SLOT_HOUR = 9;

/** A day (`2026-12-12`, in the displayed zone) and a whole hour (0 to 23). */
export type MailSlot = { day: string; hour: number };

/**
 * The event a mail makes. The detected appointment is used when it falls on the
 * dropped day (or on any day when `anyDay` is true: the reader icon); otherwise
 * a one-hour event at the slot hour. Title, place and people come from
 * `appointmentPrefill`. `detected` tells whether the detected appointment was used.
 */
export function mailEventInput({
  content,
  suggestions,
  slot,
  zone,
  anyDay,
  fallbackTitle,
}: {
  content: PrefillMessage;
  suggestions: { candidates: PrefillCandidate[] };
  slot: MailSlot;
  zone: string;
  anyDay: boolean;
  fallbackTitle: string;
}): { input: AppointmentInput; detected: boolean } {
  const candidate = suggestions.candidates[0];
  const startMs = candidate ? Date.parse(candidate.start) : Number.NaN;
  const detected =
    candidate !== undefined &&
    !Number.isNaN(startMs) &&
    (anyDay || dayKey(fieldsIn(startMs, zone)) === slot.day);
  const chosen: PrefillCandidate =
    detected && candidate
      ? candidate
      : {
          start: new Date(
            instantAt({ ...parseDayKey(slot.day), h: slot.hour }, zone),
          ).toISOString(),
          title: "",
        };
  return {
    input: appointmentPrefill(chosen, content, fallbackTitle),
    detected,
  };
}

/** The next whole hour today in `zone`; from 23:00 on, 09:00 tomorrow. */
export function nextHourSlot(now: number, zone: string): MailSlot {
  const f = fieldsIn(now, zone);
  const day = dayKey(f);
  return f.h + 1 > 23
    ? { day: addDays(day, 1), hour: DEFAULT_SLOT_HOUR }
    : { day, hour: f.h + 1 };
}
