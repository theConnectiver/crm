import { useSearchParams } from "react-router";
import { CalendarModule } from "./CalendarModule";
import { CALENDAR_PATH } from "./route";

/** A real calendar day (2026-02-30 and 2026-99-99 are not). */
const realDay = (value: string | null): string | undefined => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : undefined;
};

/**
 * The Agenda screen: no frame; the h1 is "Agenda", the period is an h2.
 * `?date=YYYY-MM-DD` opens it on that day (a search result for an event);
 * `&event=<id>` also scrolls to that event and focuses it.
 */
export const CalendarPage = () => {
  const [params] = useSearchParams();
  const day = realDay(params.get("date"));
  const event = params.get("event");
  return (
    <CalendarModule
      initialDay={day}
      foundEvent={day ? event || undefined : undefined}
    />
  );
};

CalendarPage.path = CALENDAR_PATH;
