import { differenceInCalendarDays, format, isSameYear } from "date-fns";
import { enUS, fr } from "date-fns/locale";

type Translate = (key: string, options?: Record<string, unknown>) => string;

const dateLocale = (locale: string) => (locale.startsWith("fr") ? fr : enUS);

/** "14:02" */
export const formatClock = (ts: number): string =>
  format(new Date(ts), "HH:mm");

/**
 * The moment of a bubble, for its accessible name: "mardi 14:02" within the
 * last 7 days, else "20 nov. 09:05", with the year when it is not this year.
 */
export const formatStamp = (ts: number, now: Date, locale: string): string => {
  const date = new Date(ts);
  const options = { locale: dateLocale(locale) };
  const days = differenceInCalendarDays(now, date);
  if (days >= 0 && days < 7) return format(date, "EEEE HH:mm", options);
  return format(
    date,
    isSameYear(now, date) ? "d MMM HH:mm" : "d MMM yyyy HH:mm",
    options,
  );
};

/** Day separator text: "Aujourd'hui", "Hier", "vendredi 20 novembre", "31 décembre 2025". */
export const dayLabel = (
  ts: number,
  now: Date,
  locale: string,
  translate: Translate,
): string => {
  const date = new Date(ts);
  const days = differenceInCalendarDays(now, date);
  if (days === 0) return translate("crm.hub.timeline.today");
  if (days === 1) return translate("crm.hub.timeline.yesterday");
  return format(date, isSameYear(now, date) ? "EEEE d MMMM" : "d MMMM yyyy", {
    locale: dateLocale(locale),
  });
};

/** Header presence line: "Dernier échange il y a 2 h". */
export const lastExchangeLabel = (
  ts: number,
  now: Date,
  locale: string,
  translate: Translate,
): string => {
  const minutes = Math.floor(Math.max(0, now.getTime() - ts) / 60_000);
  if (minutes < 1) return translate("crm.hub.timeline.last_exchange.just_now");
  if (minutes < 60) {
    return translate("crm.hub.timeline.last_exchange.minutes", { n: minutes });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return translate("crm.hub.timeline.last_exchange.hours", { n: hours });
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return translate("crm.hub.timeline.last_exchange.days", { n: days });
  }
  return translate("crm.hub.timeline.last_exchange.date", {
    date: format(new Date(ts), "d MMM yyyy", { locale: dateLocale(locale) }),
  });
};
