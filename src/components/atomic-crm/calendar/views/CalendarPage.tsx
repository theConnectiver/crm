import { CalendarModule } from "./CalendarModule";
import { CALENDAR_PATH } from "./route";

/** The Agenda screen: no frame; the h1 is "Agenda", the period is an h2. */
export const CalendarPage = () => <CalendarModule />;

CalendarPage.path = CALENDAR_PATH;
