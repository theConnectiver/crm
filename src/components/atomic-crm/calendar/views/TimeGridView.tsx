import { useTranslate } from "ra-core";
import { EventLabel } from "./EventLabel";
import type { ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import { naiveMs, parseDayKey } from "./zonedTime";

const HOUR_PX = 48;

/** Hours down the side, one column per day; the week and the day view. */
export const TimeGridView = ({
  days,
  today,
  byDay,
  ctx,
}: {
  days: string[];
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
}) => {
  const translate = useTranslate();
  const columns = `3rem repeat(${days.length}, minmax(0, 1fr))`;
  const text = (day: string, options: object) =>
    new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC", ...options }).format(
      naiveMs(parseDayKey(day)),
    );
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[36rem]">
        <div
          className="grid border-b text-xs"
          style={{ gridTemplateColumns: columns }}
        >
          <div />
          {days.map((day) => {
            const allDay = (byDay.get(day) ?? []).filter((s) => s.occ.allDay);
            return (
              <div key={day} className="border-l px-1 py-1 min-w-0">
                <time
                  dateTime={day}
                  className={day === today ? "font-bold underline" : undefined}
                >
                  {text(day, { weekday: "short", day: "numeric" })}
                </time>
                {allDay.length > 0 ? (
                  <ul
                    aria-label={`${translate("crm.calendar.all_day")}, ${text(day, { dateStyle: "full" })}`}
                  >
                    {allDay.map((segment) => (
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
                    className="absolute overflow-hidden border-l-4 px-1 text-xs"
                    style={{
                      borderLeftColor: ctx.colors[segment.occ.calendarId],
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
