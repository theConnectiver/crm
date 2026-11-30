import { CalendarModule } from "./CalendarModule";
import { CALENDAR_PATH } from "./route";

/** The Agenda screen: no frame, the title of the period is the page's h1. */
export const CalendarPage = () => <CalendarModule />;

CalendarPage.path = CALENDAR_PATH;
