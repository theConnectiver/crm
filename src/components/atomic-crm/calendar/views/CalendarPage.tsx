import { useTranslate } from "ra-core";
import { CalendarModule } from "./CalendarModule";
import { CALENDAR_PATH } from "./route";

export const CalendarPage = () => {
  const translate = useTranslate();
  return (
    <div className="max-w-screen-xl mx-auto mt-4 flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {translate("crm.calendar.title")}
      </h1>
      <CalendarModule />
    </div>
  );
};

CalendarPage.path = CALENDAR_PATH;
