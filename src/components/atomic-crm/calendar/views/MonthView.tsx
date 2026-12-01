import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import { toneOf } from "./viewContext";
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
  onOpenDay,
}: {
  anchor: string;
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenDay: (day: string) => void;
}) => {
  const translate = useTranslate();
  const { first, from } = monthRange(anchor);
  const month = first.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div className="border-t border-l min-[760px]:overflow-x-auto">
      <div className="min-[760px]:min-w-[44rem]">
        <ol
          aria-hidden="true"
          className="grid grid-cols-7 text-xs font-semibold text-muted-foreground"
        >
          {days.slice(0, 7).map((day) => (
            <li
              key={day}
              className="border-r border-b p-2 max-[759px]:px-0 max-[759px]:py-1.5 max-[759px]:text-center"
            >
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
                  "relative flex min-h-26 min-w-0 flex-col gap-0.5 border-b border-r p-1.5 text-xs max-[759px]:min-h-16 max-[759px]:items-center max-[759px]:p-0",
                  !day.startsWith(month) && "opacity-60",
                )}
              >
                <button
                  type="button"
                  aria-label={translate("crm.calendar.open_day", {
                    day: label,
                  })}
                  aria-current={day === today ? "date" : undefined}
                  onClick={() => onOpenDay(day)}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-full text-[13px] font-medium outline-0 hover:bg-act focus-visible:outline-2 focus-visible:outline-ring max-[759px]:size-11",
                    day === today &&
                      "bg-primary text-primary-foreground hover:bg-primary",
                  )}
                >
                  {Number(day.slice(8))}
                </button>
                {segments.length > 0 ? (
                  <span
                    aria-hidden="true"
                    className="flex gap-0.5 min-[760px]:hidden"
                  >
                    {segments.slice(0, 4).map((segment) => (
                      <span
                        key={segment.occ.key}
                        className={cn(
                          "size-1.5 rounded-full",
                          toneOf(ctx, segment.occ.calendarId).dot,
                        )}
                      />
                    ))}
                  </span>
                ) : null}
                {segments.length > 0 ? (
                  // Phone: the grid shows dots; the titles stay for screen readers.
                  <ul aria-label={label} className="max-[759px]:sr-only">
                    {segments.map((segment) => (
                      <li
                        key={segment.occ.key}
                        className={cn(
                          "mb-0.5 rounded px-1.5 py-0.5",
                          toneOf(ctx, segment.occ.calendarId).chip,
                        )}
                      >
                        <EventLabel
                          occ={segment.occ}
                          ctx={ctx}
                          chip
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
    </div>
  );
};
