import { useTranslate } from "ra-core";
import { EventLabel } from "./EventLabel";
import { listRange } from "./ranges";
import { timeText, type ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import { addDays, naiveMs, parseDayKey } from "./zonedTime";

/** The month's events, day by day, in time order. */
export const ListView = ({
  anchor,
  byDay,
  ctx,
}: {
  anchor: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
}) => {
  const translate = useTranslate();
  const { from, to } = listRange(anchor);
  const days: string[] = [];
  for (let day = from; day < to; day = addDays(day, 1)) {
    if (byDay.has(day)) days.push(day);
  }
  if (days.length === 0) {
    return (
      <p
        role="status"
        className="border-t px-4 py-10 text-center text-[13px] text-muted-foreground"
      >
        {translate("crm.calendar.empty")}
      </p>
    );
  }
  return (
    <div className="border-t">
      {days.map((day) => {
        const label = new Intl.DateTimeFormat(ctx.locale, {
          timeZone: "UTC",
          dateStyle: "full",
        }).format(naiveMs(parseDayKey(day)));
        return (
          <section key={day} aria-label={label} className="border-b">
            <h3 className="px-2 pt-3 pb-1 text-sm font-semibold first-letter:uppercase">
              {label}
            </h3>
            <ul>
              {byDay.get(day)!.map((segment) => (
                <li
                  key={`${segment.occ.key}/${day}`}
                  className="flex gap-3 px-2 py-1.5 text-sm"
                >
                  <span className="w-28 shrink-0 whitespace-nowrap tabular-nums text-muted-foreground">
                    {segment.occ.allDay
                      ? translate("crm.calendar.all_day")
                      : `${timeText(segment.occ.startMs, ctx)} - ${timeText(segment.occ.endMs, ctx)}`}
                  </span>
                  <EventLabel
                    occ={segment.occ}
                    ctx={ctx}
                    untitled={translate("crm.calendar.untitled")}
                    showTime={false}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};
