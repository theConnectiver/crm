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
      <p role="status" className="p-6 text-sm text-muted-foreground">
        {translate("crm.calendar.empty")}
      </p>
    );
  }
  return (
    <div>
      {days.map((day) => {
        const label = new Intl.DateTimeFormat(ctx.locale, {
          timeZone: "UTC",
          dateStyle: "full",
        }).format(naiveMs(parseDayKey(day)));
        return (
          <section key={day} aria-label={label} className="border-b">
            <h3 className="px-4 py-2 text-sm font-semibold">{label}</h3>
            <ul>
              {byDay.get(day)!.map((segment) => (
                <li
                  key={`${segment.occ.key}/${day}`}
                  className="flex gap-3 px-4 py-1 text-sm"
                >
                  <span className="w-24 shrink-0 tabular-nums text-muted-foreground">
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
