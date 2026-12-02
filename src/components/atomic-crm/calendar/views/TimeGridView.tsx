import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import { EventLabel } from "./EventLabel";
import { toneOf, type ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import { naiveMs, parseDayKey } from "./zonedTime";

const HOUR_PX = 48;

/** Hours down the side, one column per day; the week and the day view. */
export const TimeGridView = ({
  days,
  today,
  byDay,
  ctx,
  onOpenDay,
}: {
  days: string[];
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenDay?: (day: string) => void;
}) => {
  const translate = useTranslate();
  // Overlapping events sit side by side: a day gets at least 7rem per lane, so
  // every title stays readable (the grid scrolls inside its frame if needed).
  const columns = `3rem ${days
    .map((day) => {
      const lanes = Math.max(
        1,
        ...(byDay.get(day) ?? [])
          .filter((s) => !s.occ.allDay)
          .map((s) => s.lanes),
      );
      return `minmax(${lanes * 7}rem, 1fr)`;
    })
    .join(" ")}`;
  const text = (day: string, options: object) =>
    new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC", ...options }).format(
      naiveMs(parseDayKey(day)),
    );
  return (
    <div className="overflow-x-auto border-t">
      <div className={cn(days.length > 1 && "min-w-[36rem]")}>
        <div
          className="grid border-b text-xs"
          style={{ gridTemplateColumns: columns }}
        >
          <div />
          {days.map((day) => {
            const allDay = (byDay.get(day) ?? []).filter((s) => s.occ.allDay);
            return (
              <div key={day} className="min-w-0 border-l p-2">
                <div className="flex items-center gap-2 max-md:flex-col max-md:gap-0">
                  <span className="text-xs text-muted-foreground">
                    {text(day, { weekday: "short" })}
                  </span>
                  {onOpenDay ? (
                    <button
                      type="button"
                      aria-label={translate("crm.calendar.open_day", {
                        day: text(day, { dateStyle: "full" }),
                      })}
                      aria-current={day === today ? "date" : undefined}
                      onClick={() => onOpenDay(day)}
                      className={cn(
                        "inline-flex size-7 items-center justify-center rounded-full text-[13px] font-medium outline-0 hover:bg-act focus-visible:outline-2 focus-visible:outline-ring max-md:size-11",
                        day === today &&
                          "bg-primary text-primary-foreground hover:bg-primary",
                      )}
                    >
                      {Number(day.slice(8))}
                    </button>
                  ) : (
                    <time dateTime={day} className="text-[13px] font-medium">
                      {Number(day.slice(8))}
                    </time>
                  )}
                </div>
                {allDay.length > 0 ? (
                  <ul
                    aria-label={`${translate("crm.calendar.all_day")}, ${text(day, { dateStyle: "full" })}`}
                  >
                    {allDay.map((segment) => (
                      <li
                        key={segment.occ.key}
                        className={cn(
                          "mt-1 rounded px-1.5 py-0.5 text-xs",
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
              </div>
            );
          })}
        </div>
        <div
          className="grid"
          style={{
            gridTemplateColumns: columns,
            height: `${24 * HOUR_PX}px`,
          }}
        >
          <ol aria-hidden="true" className="text-xs text-muted-foreground">
            {Array.from({ length: 24 }, (_, hour) => (
              <li key={hour} style={{ height: HOUR_PX }} className="px-1">
                {String(hour).padStart(2, "0")}:00
              </li>
            ))}
          </ol>
          {days.map((day) => (
            <ul
              key={day}
              aria-label={text(day, { dateStyle: "full" })}
              className="relative border-l"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(to bottom, transparent 0, transparent calc(3rem - 1px), var(--border) calc(3rem - 1px), var(--border) 3rem)",
              }}
            >
              {(byDay.get(day) ?? [])
                .filter((s) => !s.occ.allDay)
                .map((segment) => (
                  <li
                    key={`${segment.occ.key}/${day}`}
                    title={segment.occ.title}
                    className={cn(
                      "absolute overflow-hidden rounded px-1.5 py-0.5 text-xs leading-tight",
                      toneOf(ctx, segment.occ.calendarId).chip,
                    )}
                    style={{
                      top: (segment.startMin / 60) * HOUR_PX,
                      height: Math.max(
                        14,
                        ((segment.endMin - segment.startMin) / 60) * HOUR_PX,
                      ),
                      left: `${(segment.lane / segment.lanes) * 100}%`,
                      width: `${100 / segment.lanes}%`,
                    }}
                  >
                    <EventLabel
                      occ={segment.occ}
                      ctx={ctx}
                      chip
                      wrap
                      untitled={translate("crm.calendar.untitled")}
                    />
                  </li>
                ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
};
