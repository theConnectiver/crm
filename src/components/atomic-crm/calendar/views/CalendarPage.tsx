import { useSearchParams } from "react-router";
import { CalendarModule } from "./CalendarModule";
import { CALENDAR_PATH } from "./route";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The Agenda screen: no frame; the h1 is "Agenda", the period is an h2.
 * `?date=YYYY-MM-DD` opens it on that day (a search result for an event).
 */
export const CalendarPage = () => {
  const [params] = useSearchParams();
  const date = params.get("date");
  return (
    <CalendarModule initialDay={date && DAY.test(date) ? date : undefined} />
  );
};

CalendarPage.path = CALENDAR_PATH;
