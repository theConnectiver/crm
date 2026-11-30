import { isValidZone } from "./zonedTime";

/** The zones offered, by IANA name: about forty places that cover the usual cases. */
const ZONES = [
  "UTC",
  "Europe/Paris",
  "Europe/London",
  "Europe/Lisbon",
  "Europe/Madrid",
  "Europe/Brussels",
  "Europe/Berlin",
  "Europe/Zurich",
  "Europe/Rome",
  "Europe/Athens",
  "Europe/Helsinki",
  "Europe/Istanbul",
  "Europe/Moscow",
  "Africa/Casablanca",
  "Africa/Algiers",
  "Africa/Tunis",
  "Africa/Dakar",
  "Africa/Lagos",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Bangkok",
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "Pacific/Tahiti",
  "Indian/Reunion",
  "America/Martinique",
  "America/Cayenne",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Montreal",
  "America/Mexico_City",
];

const place = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");

/** "Paris · heure d’Europe centrale": the place, then the zone's name in the language. */
export const zoneLabel = (zone: string, locale: string): string => {
  if (zone === "UTC") {
    return new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      timeZoneName: "long",
    })
      .formatToParts(0)
      .find((part) => part.type === "timeZoneName")!.value;
  }
  const name = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    timeZoneName: "longGeneric",
  })
    .formatToParts(0)
    .find((part) => part.type === "timeZoneName")?.value;
  return name ? `${place(zone)} · ${name}` : place(zone);
};

/** The short list, with the zone in use added when it is not in it. */
export const zoneChoices = (
  current: string,
  locale: string,
): { value: string; label: string }[] =>
  [...ZONES, ...(isValidZone(current) ? [current] : [])]
    .filter((zone, index, list) => list.indexOf(zone) === index)
    .map((value) => ({ value, label: zoneLabel(value, locale) }));
