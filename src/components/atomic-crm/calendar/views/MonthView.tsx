import { useTranslate } from "ra-core";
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
}: {
  anchor: string;
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenDay: (day: string) => void;
  onOpenEvent: (occ: Occurrence) => void;
  /** A mail dropped on a day (09:00 slot). Without it the cells accept no drop. */
  onDropMail?: (payload: MailDragPayload, slot: MailSlot) => void;
}) => {
  const translate = useTranslate();
  const { first, from } = monthRange(anchor);
  const month = first.slice(0, 7);
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div className="border-t border-l md:overflow-x-auto">
      <div className="md:min-w-[44rem]">
        <ol
          aria-hidden="true"
          className="grid grid-cols-7 text-xs font-semibold text-muted-foreground"
        >
          {days.slice(0, 7).map((day) => (
            <li
              key={day}
              className="border-r border-b p-2 max-md:px-0 max-md:py-1.5 max-md:text-center"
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
                {...(onDropMail
                  ? mailDropProps((payload) =>
                      onDropMail(payload, { day, hour: DEFAULT_SLOT_HOUR }),
                    )
                  : {})}
                className={cn(
                  "relative flex min-h-26 min-w-0 flex-col gap-0.5 border-b border-r p-1.5 text-xs data-[mail-over]:bg-act max-md:min-h-16 max-md:items-center max-md:p-0",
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
                    "inline-flex size-7 items-center justify-center rounded-full text-[13px] font-medium outline-0 hover:bg-act focus-visible:outline-2 focus-visible:outline-ring max-md:size-11",
                    day === today
                      ? "bg-primary text-primary-foreground hover:bg-primary"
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
                        className={cn(
                          "mb-0.5 rounded",
                          toneOf(ctx, segment.occ.calendarId).chip,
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
