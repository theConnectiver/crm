import { differenceInCalendarDays, parseISO } from "date-fns";

import { formatDueDate } from "./formatDueDate";

type Translate = (key: string, options?: Record<string, unknown>) => string;

export type RelativeDue = {
  /** "Aujourd’hui", "Demain, 14:30", "Dans 3 j", "En retard de 2 j", or a date. */
  text: string;
  isOverdue: boolean;
};

/** From this many days ahead the absolute date is shown instead of "Dans N j". */
const ABSOLUTE_FROM_DAYS = 7;

/**
 * A task due date as a short relative phrase, by calendar day (not by 24 h
 * blocks): today, tomorrow, "Dans N j" up to six days ahead, "En retard de N j"
 * once the day is past. A timestamp keeps its time on a 24-hour clock except
 * when overdue; a date-only value has none. A week or more ahead the absolute
 * date of `formatDueDate` is shown. No due date, or an unreadable one: null.
 */
export const formatRelativeDue = (
  value: string | null | undefined,
  locale: string,
  translate: Translate,
  now: Date = new Date(),
): RelativeDue | null => {
  if (!value) return null;
  const due = parseISO(value);
  if (Number.isNaN(due.getTime())) return null;

  const days = differenceInCalendarDays(due, now);
  if (days >= ABSOLUTE_FROM_DAYS) {
    return { text: formatDueDate(value, locale), isOverdue: false };
  }
  if (days < 0) {
    return {
      text: translate("resources.tasks.due.overdue", { days: -days }),
      isOverdue: true,
    };
  }

  const label =
    days === 0
      ? translate("resources.tasks.due.today")
      : days === 1
        ? translate("resources.tasks.due.tomorrow")
        : translate("resources.tasks.due.in_days", { days });
  const hasTime = value.length > 10;
  const time = hasTime
    ? due.toLocaleTimeString(locale, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : "";
  return { text: time ? `${label}, ${time}` : label, isOverdue: false };
};
