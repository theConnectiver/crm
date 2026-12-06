import type { Recipient } from "../../mail/compose/composeApi";
import { instantToParts, partsToInstant } from "../../../ui/date-time-zone";
import { addDays, dayKey, parseDayKey } from "../views/zonedTime";
import type { Appointment } from "./appointmentsApi";

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The zone of the date-time field by default (`DATE_TIME_FIELD_TIME_ZONE`). */
export const DEFAULT_ZONE = "Europe/Paris";
const TIMED_START_HOUR = 9;
const TIMED_END_HOUR = 10;
const HOUR_MS = 3_600_000;

export type FormValues = {
  title: string;
  /**
   * An ISO instant, or `YYYY-MM-DD` when `allDay`; empty when not chosen yet.
   * In all-day mode `end` is the LAST day (inclusive), unlike the server.
   */
  start: string;
  end: string;
  allDay: boolean;
  /** IANA zone the wall time is chosen in. */
  timeZone: string;
  /** JMAP calendar id, or empty for the default calendar. */
  calendarId: string;
  location: string;
  /** The invited people, one entry per address (chips of the participants field). */
  participants: Recipient[];
  /** The deal a new event is linked to, or null. */
  dealId: number | null;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** An instant (or any date string) to UTC without milliseconds, or null. */
export function toUtc(value: string): string | null {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? null
    : d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

const dayOf = (instant: string, zone: string): string =>
  dayKey(instantToParts(Date.parse(instant), zone));

const atHour = (day: string, hour: number, zone: string): string => {
  const f = parseDayKey(day);
  return iso(partsToInstant({ y: f.y, m: f.m, d: f.d, h: hour, min: 0 }, zone));
};

/** A range a new event opens on (dragged over the Agenda grid): UTC ISO instants and the zone the grid shows. */
export type DefaultRange = { start: string; end: string; timeZone?: string };

/** The form for a saved event, or an empty one (with the deal, guests and range it opens with). */
export function initialValues(
  appointment: Appointment | undefined,
  dealId: number | undefined,
  defaultParticipants: string[],
  range?: DefaultRange,
): FormValues {
  const allDay = appointment?.allDay === true;
  return {
    title: appointment?.title ?? "",
    start: appointment?.start ?? range?.start ?? "",
    end: appointment
      ? allDay
        ? addDays(appointment.end, -1)
        : appointment.end
      : (range?.end ?? ""),
    allDay,
    timeZone: appointment?.timeZone ?? range?.timeZone ?? DEFAULT_ZONE,
    calendarId: appointment?.calendarId ?? "",
    location: appointment?.location ?? "",
    participants: appointment
      ? appointment.participants.map((p) =>
          p.name ? { email: p.email, name: p.name } : { email: p.email },
        )
      : defaultParticipants.map((email) => ({ email })),
    dealId: appointment ? appointment.dealId : (dealId ?? null),
  };
}

/** Turn all-day on or off, converting start and end together (the server needs both). */
export function switchAllDay(values: FormValues, allDay: boolean): FormValues {
  if (allDay === values.allDay) return values;
  const zone = values.timeZone;
  return allDay
    ? {
        ...values,
        allDay,
        start: values.start ? dayOf(values.start, zone) : "",
        end: values.end ? dayOf(values.end, zone) : "",
      }
    : {
        ...values,
        allDay,
        start: values.start ? atHour(values.start, TIMED_START_HOUR, zone) : "",
        end: values.end ? atHour(values.end, TIMED_END_HOUR, zone) : "",
      };
}

/** Change the zone and keep the wall-clock times (09:00 stays 09:00 in the new zone). */
export function changeZone(values: FormValues, timeZone: string): FormValues {
  if (values.allDay || timeZone === values.timeZone) {
    return { ...values, timeZone };
  }
  const move = (value: string) =>
    value
      ? iso(
          partsToInstant(
            instantToParts(Date.parse(value), values.timeZone),
            timeZone,
          ),
        )
      : "";
  return {
    ...values,
    timeZone,
    start: move(values.start),
    end: move(values.end),
  };
}

/** Set the start; an empty end follows it (one hour later, or the same day when all-day). */
export function withStart(values: FormValues, start: string): FormValues {
  const end =
    values.end === "" && start !== ""
      ? values.allDay
        ? start
        : iso(Date.parse(start) + HOUR_MS)
      : values.end;
  return { ...values, start, end };
}

/** A catalogue key under `crm.calendar.editor.errors`, with its parameters. */
export type FormError = { key: string; params?: { address: string } };

export type Parsed =
  | {
      ok: true;
      value: {
        title: string;
        /** UTC instants, or `YYYY-MM-DD` dates (end exclusive) when `allDay`. */
        start: string;
        end: string;
        allDay: boolean;
        /** Null when all-day: the server refuses a zone then. */
        timeZone: string | null;
        location: string | null;
        participants: { email: string; name?: string }[];
      };
    }
  | { ok: false; error: FormError };

/** Check the form and turn it into what the server takes. The error names the catalogue text to show. */
export function parseForm(values: FormValues): Parsed {
  const title = values.title.trim();
  if (title === "") return { ok: false, error: { key: "title_required" } };
  let start: string;
  let end: string;
  if (values.allDay) {
    if (!DAY.test(values.start) || !DAY.test(values.end)) {
      return { ok: false, error: { key: "dates_required" } };
    }
    if (values.end < values.start) {
      return { ok: false, error: { key: "end_after_start" } };
    }
    start = values.start;
    end = addDays(values.end, 1);
  } else {
    const utcStart = toUtc(values.start);
    const utcEnd = toUtc(values.end);
    if (!utcStart || !utcEnd) {
      return { ok: false, error: { key: "dates_required" } };
    }
    if (Date.parse(utcEnd) <= Date.parse(utcStart)) {
      return { ok: false, error: { key: "end_after_start" } };
    }
    start = utcStart;
    end = utcEnd;
  }
  const bad = values.participants.find((p) => !EMAIL.test(p.email));
  if (bad)
    return {
      ok: false,
      error: { key: "invalid_address", params: { address: bad.email } },
    };
  return {
    ok: true,
    value: {
      title,
      start,
      end,
      allDay: values.allDay,
      timeZone: values.allDay ? null : values.timeZone,
      location: values.location.trim() || null,
      participants: values.participants.map((p) =>
        p.name ? { email: p.email, name: p.name } : { email: p.email },
      ),
    },
  };
}
