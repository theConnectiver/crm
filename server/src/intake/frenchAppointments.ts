// Finds appointments proposed in French free text: `chrono-node` reads the
// dates, an in-house guard layer decides which readings are worth a card.
// See adr/ADR-018-chrono-node.md. Pure: text and clock in, candidates out.

import * as chrono from "chrono-node";
import {
  parisInstant,
  parisIso,
  parisOffsetMinutes,
  parisWall,
  type Wall,
} from "./parisTime.ts";

export type AppointmentCandidate = {
  /** `2026-12-08T14:00:00+01:00` (Europe/Paris). */
  start: string;
  end?: string;
  allDay: false;
  title: string;
  place?: string;
  /** The sentence the reading comes from, as offsets in the text given. */
  sourceSpan: { start: number; end: number; text: string };
};

export type DetectOptions = {
  /** Date of the message: "demain" and "mardi" are read from it. */
  referenceDate: Date;
  /** Readings before this instant are refused (default: the reference date). */
  now?: Date;
};

/** Text read, in characters; the rest is ignored. */
export const MAX_TEXT_CHARS = 64 * 1024;
const MAX_SENTENCE_CHARS = 400;
const MAX_SENTENCES = 60;
const MAX_CANDIDATES = 5;
/** Stops a pathological input even if the caps above let it through. */
const BUDGET_MS = 100;
/** A date given without a year, already past this year, may mean next year only this close. */
const NEXT_YEAR_MAX_DAYS = 150;

const DAY = 86_400_000;
const WEEKDAYS = [
  "dimanche",
  "lundi",
  "mardi",
  "mercredi",
  "jeudi",
  "vendredi",
  "samedi",
];
const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
const NUMBER_WORDS: Record<string, string> = {
  un: "1",
  une: "1",
  deux: "2",
  trois: "3",
  quatre: "4",
  cinq: "5",
  six: "6",
  sept: "7",
  huit: "8",
  neuf: "9",
  dix: "10",
};

/** A sentence worth parsing mentions an hour. */
const HOUR_HINT = /\d\s*(?:h|heures?)(?![a-zà-ÿ])|\d:\d\d|\bmidi\b|\bminuit\b/i;
const PAST = /\b(?:hier|avant-hier|dernier|dernière|derniers|passée?)\b/i;
const NOT_AN_APPOINTMENT =
  /\b(?:factur\w*|échéance|horaires?|ouvert(?:e|s)?|ouverture|fermé(?:e|s)?|expire|devis|abonnement|colis|commande|paiement|payable|décolle|vol|mise? à jour|archiv\w*|en semaine)\b/i;
const WEEKDAY_RANGE = new RegExp(
  `\\b(?:du|de)\\s+(?:${WEEKDAYS.join("|")})\\s+(?:au|à)\\s+(?:${WEEKDAYS.join("|")})\\b`,
  "i",
);
const AGO = /\bil y a\s+(?:\d|un\b|une\b|deux\b|trois\b|quelques\b)/i;
/** Words that make a bare time ("à 16h", no day) an appointment. */
const TIME_ONLY_INTENT =
  /\b(?:pass(?:e|er|erai|erez|ons)|appel(?:er|le|ez|ons)?|rappel(?:er|le|ons)?|coup de fil|call|visio|rdv|rendez-vous|réunion|rejoindre|retrouv\w*|déjeun\w*|dîn\w*|venir|viens|voir)\b/i;

const TITLES: [RegExp, string][] = [
  [/\b(?:rdv|rendez-vous)\b/i, "Rendez-vous"],
  [/\bréunion\b/i, "Réunion"],
  [/\bvisio\b/i, "Visio"],
  [/\b(?:appel|appeler|call|coup de fil|téléphon\w*)\b/i, "Appel"],
  [/\b(?:déjeun\w*|dîn\w*)\b/i, "Repas"],
  [/\bentretien\b/i, "Entretien"],
  [/\bsoutenance\b/i, "Soutenance"],
  [/\bformation\b/i, "Formation"],
  [/\bsignature\b/i, "Signature"],
];

/**
 * Length-preserving: quoted lines, the signature and the reply header give
 * blanks, so offsets in the result stay offsets in the text given.
 */
export function blankQuotedText(text: string): string {
  let cut = false;
  return text
    .split("\n")
    .map((line) => {
      if (cut) return " ".repeat(line.length);
      if (
        /^--\s?$/.test(line) ||
        /^\s*(?:Le .{4,200} a écrit\s*:|On .{4,200} wrote:|-{2,}\s*(?:message d'origine|original message)\b)/i.test(
          line,
        )
      ) {
        cut = true;
        return " ".repeat(line.length);
      }
      return /^\s*>/.test(line) ? " ".repeat(line.length) : line;
    })
    .join("\n");
}

type Sentence = { start: number; text: string };

function sentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    let from = 0;
    for (const piece of line.split(/(?<=[.!?])\s+/)) {
      const at = line.indexOf(piece, from);
      from = at + piece.length;
      if (piece.trim() !== "") out.push({ start: offset + at, text: piece });
    }
    offset += line.length + 1;
  }
  return out;
}

/** The writing chrono reads: "10 h 15", "midi", "après-demain", "mercredi 9". */
function normalize(sentence: string, ref: Wall): string {
  let t = sentence
    .replace(/(\d)\s*(?:h|heures?)\s*(\d{2})\b/gi, "$1h$2")
    .replace(/(\d)\s*heures?\b/gi, "$1h")
    .replace(/\bmidi\b/gi, "12h")
    .replace(/\bminuit\b/gi, "00h")
    .replace(/après-demain/gi, "dans 2 jours")
    .replace(
      /\bdans\s+(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+jours?\b/gi,
      (_m, w: string) => `dans ${NUMBER_WORDS[w.toLowerCase()]} jours`,
    );
  // "mercredi 9" (no month): the next such weekday that is the 9th.
  t = t.replace(
    new RegExp(
      `\\b(${WEEKDAYS.join("|")})\\s+(\\d{1,2})(?!\\s*(?:h|:|/|\\d|${MONTHS.join("|")}))`,
      "gi",
    ),
    (m, weekday: string, day: string) => {
      const found = nextWeekdayWithDay(
        WEEKDAYS.indexOf(weekday.toLowerCase()),
        Number(day),
        ref,
      );
      return found
        ? `${weekday} ${day} ${MONTHS[found.month - 1]} ${found.year}`
        : m;
    },
  );
  return t;
}

function nextWeekdayWithDay(
  weekday: number,
  day: number,
  ref: Wall,
): { year: number; month: number } | undefined {
  for (let i = 0; i < 400; i++) {
    const d = new Date(Date.UTC(ref.year, ref.month - 1, ref.day + i));
    if (d.getUTCDay() === weekday && d.getUTCDate() === day) {
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
    }
  }
  return undefined;
}

function guarded(sentence: string): boolean {
  return !(
    AGO.test(sentence) ||
    NOT_AN_APPOINTMENT.test(sentence) ||
    WEEKDAY_RANGE.test(sentence)
  );
}

/** "sous 48h", "2 h de travail", "dans 24 h": a duration, not a time of day. */
function looksLikeDuration(before: string, after: string): boolean {
  return (
    /\b(?:sous|dans|pendant|depuis|en|environ|plus de|moins de|durant)\s*$/i.test(
      before,
    ) || /^\s*(?:h|heures?)?\s*(?:de|d'|que|qu')\s/i.test(after)
  );
}

function toWall(c: chrono.ParsedComponents): Wall {
  return {
    year: c.get("year")!,
    month: c.get("month")!,
    day: c.get("day")!,
    hour: c.get("hour")!,
    minute: c.get("minute") ?? 0,
  };
}

const wallTime = (w: Wall) => parisInstant(w).getTime();

/**
 * chrono reads a bare weekday inside the current week and a day without a
 * year inside the current year, so a reading that is already past is moved
 * forward here: a week for "jeudi 14h", a year for "le 15 janvier" (only when
 * that is near, otherwise "le 1er décembre" is a past date and is refused).
 * Doing it here keeps the result independent of the server's time zone.
 */
function resolveFuture(
  wall: Wall,
  c: chrono.ParsedComponents,
  now: number,
): Wall | undefined {
  if (wallTime(wall) >= now) return wall;
  if (c.isCertain("weekday") && !c.isCertain("day")) {
    const d = new Date(Date.UTC(wall.year, wall.month - 1, wall.day + 7));
    return {
      ...wall,
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }
  if (c.isCertain("day") && c.isCertain("month") && !c.isCertain("year")) {
    const next = { ...wall, year: wall.year + 1 };
    return (wallTime(next) - now) / DAY <= NEXT_YEAR_MAX_DAYS
      ? next
      : undefined;
  }
  return wall;
}

function placeHint(tail: string, head: string): string | undefined {
  const stop = "(?=\\s+(?:pour|avec|et|ou|afin|car|si|mais)\\b|[,.;?!]|$)";
  const street = tail.match(
    /\b(\d{1,3}(?:\s?bis)?,?\s+(?:rue|avenue|av\.?|boulevard|bd|place|chemin|impasse|quai|cours|allée)\s+[^,.;?!]+)/i,
  );
  const patterns = [
    new RegExp(`\\b(chez\\s+[^,.;?!]+?)${stop}`, "i"),
    new RegExp(`\\b(?:en\\s+)?(salle\\s+[^,.;?!]+?)${stop}`, "i"),
    new RegExp(
      `\\b(?:devant|aux?|dans)\\s+((?:la |le |l'|les )?[^,.;?!]+?)${stop}`,
      "i",
    ),
    new RegExp(
      `(?:^|\\s)à\\s+(?=la\\s|l'|[A-ZÀ-Ý])((?:la |l')?[^,.;?!]+?)${stop}`,
    ),
  ];
  // "Rendez-vous chez le médecin jeudi à 8h": the place may come first.
  const found =
    street?.[1] ??
    patterns.map((p) => tail.match(p)?.[1]).find((m) => m) ??
    head.match(patterns[0]!)?.[1];
  const place = found?.trim().slice(0, 80);
  return place === "" ? undefined : place;
}

function titleHint(sentence: string, matched: string, place?: string): string {
  const known = TITLES.find(([re]) => re.test(sentence));
  if (known) return known[1];
  let t = sentence.replace(matched, " ");
  if (place) t = t.replace(place, " ");
  t = t
    .replace(/[?!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  return t === "" ? "Rendez-vous" : t.charAt(0).toUpperCase() + t.slice(1);
}

export function detectFrenchAppointments(
  rawText: string,
  options: DetectOptions,
): AppointmentCandidate[] {
  const text = blankQuotedText(rawText.slice(0, MAX_TEXT_CHARS));
  const refWall = parisWall(options.referenceDate);
  const refInstant = options.referenceDate.getTime();
  const nowInstant = (options.now ?? options.referenceDate).getTime();
  const refOffset = parisOffsetMinutes(options.referenceDate);
  const startedAt = performance.now();
  const out: AppointmentCandidate[] = [];
  let parsed = 0;

  for (const sentence of sentences(text)) {
    if (out.length >= MAX_CANDIDATES || parsed >= MAX_SENTENCES) break;
    if (performance.now() - startedAt > BUDGET_MS) break;
    const raw = sentence.text.slice(0, MAX_SENTENCE_CHARS);
    if (!HOUR_HINT.test(raw) || !guarded(raw)) continue;
    parsed++;
    const norm = normalize(raw, refWall);
    const results = chrono.fr.parse(
      norm,
      { instant: options.referenceDate, timezone: refOffset },
      { forwardDate: false },
    );
    for (const hit of results) {
      if (out.length >= MAX_CANDIDATES) break;
      const c = hit.start;
      if (!c.isCertain("hour")) continue;
      const hasDate =
        c.isCertain("day") || c.isCertain("weekday") || c.isCertain("month");
      const before = norm.slice(Math.max(0, hit.index - 20), hit.index);
      const after = norm.slice(hit.index + hit.text.length);
      if (PAST.test(before + hit.text)) continue;
      if (looksLikeDuration(before, after)) continue;
      if (!hasDate && !TIME_ONLY_INTENT.test(norm)) continue;
      const hour = c.get("hour")!;
      if (hour > 23) continue;

      const wall = resolveFuture(toWall(c), c, nowInstant);
      if (!wall) continue;
      const startInstant = parisInstant(wall).getTime();
      if (startInstant < nowInstant || startInstant < refInstant - DAY)
        continue;

      const tail = norm.slice(hit.index + hit.text.length);
      const place = placeHint(tail, norm.slice(0, hit.index));
      const end =
        hit.end && hit.end.isCertain("hour")
          ? parisIso({
              ...wall,
              hour: hit.end.get("hour")!,
              minute: hit.end.get("minute") ?? 0,
            })
          : undefined;
      out.push({
        start: parisIso(wall),
        ...(end ? { end } : {}),
        allDay: false,
        title: titleHint(norm, hit.text, place),
        ...(place ? { place } : {}),
        sourceSpan: {
          start: sentence.start,
          end: sentence.start + sentence.text.length,
          text: sentence.text.trim(),
        },
      });
    }
  }
  return out;
}
