import { toneAt, type Tone } from "./tones";

export type ViewContext = {
  zone: string;
  locale: string;
  /** The pastel pair of each calendar. */
  tones: Record<string, Tone>;
  /** An event to scroll to and focus on its day (a search result). */
  foundEvent?: string;
};

export const toneOf = (ctx: ViewContext, calendarId: string): Tone =>
  ctx.tones[calendarId] ?? toneAt(0);

export const timeText = (ms: number, { zone, locale }: ViewContext): string =>
  new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ms);
