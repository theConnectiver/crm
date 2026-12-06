// Fingerprint of a calendar event as Stalwart returns it (HUB-17b). The server
// takes it right after it adds an appointment by itself; the undo compares it
// with the event as it is then: any difference means the user edited it, and
// an edited event is never deleted by the undo. Both sides are read back from
// Stalwart, so whatever Stalwart normalizes is normalized the same way.

import { createHash } from "node:crypto";
import type { CalendarEvent } from "../calendar/jmap.ts";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The `key` text of every object in a JSCalendar map, sorted. */
const valuesOf = (map: unknown, key: string, lower: boolean): string[] =>
  isObject(map)
    ? Object.values(map)
        .filter(isObject)
        .map((o) => (lower ? text(o[key]).trim().toLowerCase() : text(o[key])))
        .sort()
    : [];

/** Hex SHA-256 of the fields a user can change from the Agenda. */
export function eventSnapshot(event: CalendarEvent): string {
  const canonical = JSON.stringify([
    text(event.title),
    text(event.start),
    text(event.timeZone),
    text(event.duration),
    text(event.status),
    text(event.description),
    valuesOf(event.locations, "name", false),
    valuesOf(event.participants, "email", true),
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}
