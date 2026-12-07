import { useTranslate } from "ra-core";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { DEFAULT_SLOT_HOUR, type MailSlot } from "../editor/mailEvent";
import type { MailDragPayload } from "../../mail/dragPayload";
import { mailDropProps } from "./mailDrop";
import { toneOf } from "./viewContext";
import { EventLabel, EventOpenButton } from "./EventLabel";
import { monthRange } from "./ranges";
import type { ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import type { Occurrence } from "./recurrence";
import { useMonthDrag } from "./useMonthDrag";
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
  onOpenEvent,
  onDropMail,
  movable,
  onMoveEvent,
}: {
  anchor: string;
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenDay: (day: string) => void;
  onOpenEvent: (occ: Occurrence) => void;
  /** A mail dropped on a day (09:00 slot). Without it the cells accept no drop. */
  onDropMail?: (payload: MailDragPayload, slot: MailSlot) => void;
  /** Which events can be dragged to another day. Without it, and without `onMoveEvent`, none can. */
  movable?: (occ: Occurrence) => boolean;
  /** An event dropped on another day: the new instants (same time of day, same length). */
  onMoveEvent?: (
    occ: Occurrence,
    next: { startMs: number; endMs: number },
  ) => void;
}) => {
  const translate = useTranslate();
  const isMobile = useIsMobile();
  const drag = useMonthDrag({ zone: ctx.zone, movable, onMove: onMoveEvent });
  const { first, from } = monthRange(anchor);
  const month = first.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div className="border-t md:overflow-x-auto">
      <div className="md:min-w-[44rem]">
        <ol
          aria-hidden="true"
          className="grid grid-cols-7 bg-muted/50 text-xs font-medium tracking-wide text-muted-foreground uppercase"
        >
          {days.slice(0, 7).map((day) => (
            <li
              key={day}
              className="border-b p-2 max-md:px-0 max-md:py-1.5 max-md:text-center [&:not(:last-child)]:border-r"
            >
              {dayText(day, ctx, { weekday: "short" })}
            </li>
          ))}
        </ol>
        <ol className="grid grid-cols-7">
          {days.map((day) => {
            const segments = byDay.get(day) ?? [];
            const label = dayText(day, ctx, { dateStyle: "full" });
            // Phone: events are dots, so the cell carries the gesture of the day's first movable event.
            const grabbed = isMobile
              ? segments.find((segment) => drag.canMove(segment.occ))
              : undefined;
            return (
              <li
                key={day}
                data-month-day={day}
                data-drop-over={drag.preview?.day === day ? "" : undefined}
                {...(onDropMail
                  ? mailDropProps((payload) =>
                      onDropMail(payload, { day, hour: DEFAULT_SLOT_HOUR }),
                    )
                  : {})}
                {...(grabbed ? drag.moveProps(grabbed, day) : {})}
                className={cn(
                  "relative flex min-h-26 min-w-0 flex-col gap-0.5 border-b p-1.5 text-xs transition-colors duration-(--dur-fast) hover:bg-muted/40 data-[mail-over]:bg-act max-md:min-h-16 max-md:items-center max-md:p-0 max-md:select-none max-md:[-webkit-touch-callout:none] [&:not(:nth-child(7n))]:border-r [&:nth-last-child(-n+7)]:border-b-0",
                  drag.preview?.day === day && "bg-act",
                )}
              >
                <button
                  type="button"
                  aria-label={
                    segments.length > 0
                      ? translate("crm.calendar.open_day_events", {
                          day: label,
                          smart_count: segments.length,
                        })
                      : translate("crm.calendar.open_day", { day: label })
                  }
                  aria-current={day === today ? "date" : undefined}
                  onClick={() => onOpenDay(day)}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-full text-[13px] font-medium tabular-nums outline-0 hover:bg-act focus-visible:outline-2 focus-visible:outline-ring max-md:size-11",
                    day === today
                      ? "bg-primary text-primary-foreground shadow-xs hover:bg-primary"
                      : !day.startsWith(month) && "text-muted-foreground",
                  )}
                >
                  {Number(day.slice(8))}
                </button>
                {segments.length > 0 ? (
                  <span
                    aria-hidden="true"
                    className="flex items-center gap-0.5 md:hidden"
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
                    {segments.length > 4 ? (
                      <span className="text-xs leading-none text-muted-foreground">
                        +{segments.length - 4}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {segments.length > 0 ? (
                  // Phone: the grid shows dots; the titles stay for screen readers, wrapped inside the cell (sr-only would not wrap and overflow).
                  <ul
                    aria-label={label}
                    className="max-md:pointer-events-none max-md:absolute max-md:inset-0 max-md:overflow-hidden max-md:opacity-0"
                  >
                    {segments.map((segment) => (
                      <li
                        key={segment.occ.key}
                        {...(isMobile ? {} : drag.moveProps(segment, day))}
                        className={cn(
                          "mb-0.5 rounded-md",
                          toneOf(ctx, segment.occ.calendarId).chip,
                          !isMobile &&
                            drag.canMove(segment.occ) &&
                            "cursor-grab select-none [-webkit-touch-callout:none]",
                          drag.preview?.key === segment.occ.key && "opacity-40",
                        )}
                      >
                        <EventOpenButton
                          occ={segment.occ}
                          onOpen={onOpenEvent}
                          untitled={translate("crm.calendar.untitled")}
                          className="max-md:min-h-11"
                        >
                          <EventLabel
                            occ={segment.occ}
                            ctx={ctx}
                            chip
                            wrap
                            untitled={translate("crm.calendar.untitled")}
                          />
                        </EventOpenButton>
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
