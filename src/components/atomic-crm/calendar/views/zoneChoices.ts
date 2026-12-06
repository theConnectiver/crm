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

/** Places whose French name differs from the IANA one. */
const FRENCH_PLACES: Record<string, string> = {
  "Europe/London": "Londres",
  "Europe/Lisbon": "Lisbonne",
  "Europe/Brussels": "Bruxelles",
  "Europe/Athens": "Athènes",
  "Europe/Moscow": "Moscou",
  "Africa/Algiers": "Alger",
  "Africa/Cairo": "Le Caire",
  "Asia/Dubai": "Dubaï",
  "Asia/Singapore": "Singapour",
  "Indian/Reunion": "La Réunion",
  "America/Sao_Paulo": "São Paulo",
  "America/Montreal": "Montréal",
  "America/Mexico_City": "Mexico",
};

const place = (zone: string, locale: string) =>
  (locale.startsWith("fr") && FRENCH_PLACES[zone]) ||
  zone.split("/").pop()!.replace(/_/g, " ");

/** "New York", "Londres": the place of a zone, without its offset. */
export const zonePlace = place;

/**
 * "Paris (UTC+1)": the place and the offset now, short enough for a phone
 * (the long zone name was cut off at 360 px). UTC stays "UTC".
 */
export const zoneLabel = (zone: string, locale: string): string => {
  if (zone === "UTC") return "UTC";
  const offset = new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    timeZoneName: "shortOffset",
  })
    .formatToParts(Date.now())
    .find((part) => part.type === "timeZoneName")?.value;
  // English says "GMT+1", French "UTC+1": one word for both.
  return offset
    ? `${place(zone, locale)} (${offset.replace(/^GMT/, "UTC")})`
    : place(zone, locale);
};

/** The short list, with the zone in use added when it is not in it. */
export const zoneChoices = (
  current: string,
  locale: string,
): { value: string; label: string }[] =>
  [...ZONES, ...(isValidZone(current) ? [current] : [])]
    .filter((zone, index, list) => list.indexOf(zone) === index)
    .map((value) => ({ value, label: zoneLabel(value, locale) }));
