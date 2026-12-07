import { CalendarDays } from "lucide-react";
import { useTranslate } from "ra-core";
import { EmptyState } from "../../misc/EmptyState";
import { EventLabel, EventOpenButton } from "./EventLabel";
import { listRange } from "./ranges";
import { timeText, toneOf, type ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import type { Occurrence } from "./recurrence";
import { cn } from "@/lib/utils";
import { addDays, naiveMs, parseDayKey } from "./zonedTime";

/** The month's events, day by day, in time order. */
export const ListView = ({
  anchor,
  byDay,
  ctx,
  onOpenEvent,
  onCreate,
  today,
}: {
  anchor: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenEvent: (occ: Occurrence) => void;
  /** Starts a new event from the empty state. */
  onCreate?: () => void;
  /** Highlights the day number of today. */
  today?: string;
}) => {
  const translate = useTranslate();
  const { from, to } = listRange(anchor);
  const days: string[] = [];
  for (let day = from; day < to; day = addDays(day, 1)) {
    if (byDay.has(day)) days.push(day);
  }
  if (days.length === 0) {
    return (
      <div role="status">
        <EmptyState
          icon={CalendarDays}
          title={translate("crm.calendar.empty")}
          action={
            onCreate
              ? {
                  action: "newEvent",
                  label: translate("crm.calendar.new_event"),
                  onClick: onCreate,
                }
              : undefined
          }
        />
      </div>
    );
  }
  const part = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC", ...options }).format(
      naiveMs(parseDayKey(day)),
    );
  return (
    <div className="flex flex-col gap-5">
      {days.map((day) => {
        const label = part(day, { dateStyle: "full" });
        return (
          <section
            key={day}
            aria-label={label}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-3 max-md:grid-cols-[3rem_minmax(0,1fr)]"
          >
            <div aria-hidden="true" className="flex flex-col items-center pt-1">
              <span className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
                {part(day, { weekday: "short" })}
              </span>
              <span
                className={cn(
                  "mt-0.5 flex size-10 items-center justify-center rounded-full text-xl font-semibold tracking-tight tabular-nums",
                  day === today &&
                    "bg-primary text-primary-foreground shadow-xs",
                )}
              >
                {Number(day.slice(8))}
              </span>
            </div>
            <div className="min-w-0">
              <h3 className="sr-only">{label}</h3>
              <ul className="flex flex-col gap-1.5">
                {byDay.get(day)!.map((segment) => {
                  const tone = toneOf(ctx, segment.occ.calendarId);
                  return (
                    <li key={`${segment.occ.key}/${day}`}>
                      <EventOpenButton
                        occ={segment.occ}
                        onOpen={onOpenEvent}
                        untitled={translate("crm.calendar.untitled")}
                        className={cn(
                          "flex items-stretch gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-(--dur-fast) hover:bg-muted/60 max-md:min-h-11",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn("w-1 shrink-0 rounded-full", tone.dot)}
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="font-medium">
                            <EventLabel
                              occ={segment.occ}
                              ctx={ctx}
                              untitled={translate("crm.calendar.untitled")}
                              showTime={false}
                              dot={false}
                            />
                          </span>
                          <span className="tabular-nums text-xs text-muted-foreground">
                            {segment.occ.allDay
                              ? translate("crm.calendar.all_day")
                              : `${timeText(segment.occ.startMs, ctx)} - ${timeText(segment.occ.endMs, ctx)}`}
                          </span>
                        </span>
                      </EventOpenButton>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        );
      })}
    </div>
  );
};
