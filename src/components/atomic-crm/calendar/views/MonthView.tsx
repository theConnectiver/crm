import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import { EventLabel } from "./EventLabel";
import { monthRange } from "./ranges";
import type { ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import { addDays, naiveMs, parseDayKey } from "./zonedTime";

const dayText = (key: string, ctx: ViewContext, options: object) =>
  new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC", ...options }).format(
    naiveMs(parseDayKey(key)),
  );

export const MonthView = ({
  anchor,
  today,
  byDay,
  ctx,
}: {
  anchor: string;
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
}) => {
  const translate = useTranslate();
  const { first, from } = monthRange(anchor);
  const month = first.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div>
      <ol
        aria-hidden="true"
        className="grid grid-cols-7 text-xs text-muted-foreground border-b"
      >
        {days.slice(0, 7).map((day) => (
          <li key={day} className="px-2 py-1">
            {dayText(day, ctx, { weekday: "short" })}
          </li>
        ))}
      </ol>
      <ol className="grid grid-cols-7">
        {days.map((day) => {
          const segments = byDay.get(day) ?? [];
          const label = dayText(day, ctx, { dateStyle: "full" });
          return (
            <li
              key={day}
              className={cn(
                "h-28 min-w-0 overflow-y-auto border-b border-r px-1 py-1 text-xs",
                !day.startsWith(month) && "text-muted-foreground",
              )}
            >
              <time
                dateTime={day}
                aria-label={label}
                className={cn(
                  "block px-1 text-xs",
                  day === today && "font-bold underline",
                )}
              >
                {Number(day.slice(8))}
              </time>
              {segments.length > 0 ? (
                <ul aria-label={label}>
                  {segments.map((segment) => (
                    <li key={segment.occ.key} className="py-0.5">
                      <EventLabel
                        occ={segment.occ}
                        ctx={ctx}
                        untitled={translate("crm.calendar.untitled")}
                      />
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
