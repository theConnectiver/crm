import { useTranslate } from "ra-core";
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { EventLabel } from "./EventLabel";
import { toneOf, type ViewContext } from "./viewContext";
import type { Segment } from "./layout";
import { naiveMs, parseDayKey } from "./zonedTime";

/**
 * Wide screens use the lane-based template (`--cols`); a phone uses `--pcols`:
 * three days across (`--col`, a third of the width left of the hour gutter),
 * at least 7rem per lane for a crowded day.
 */
const gridColumns = "grid-cols-[var(--cols)] max-md:grid-cols-[var(--pcols)]";

const HOUR_PX = 48;
/** Width of the hour gutter, in px (3rem). */
const GUTTER_PX = 48;
/** Days in view at once on a phone: the rest scrolls sideways, snapped to a day. */
const PHONE_DAYS = 3;

/** Marks the searched-for event so that it can be scrolled to and focused. */
const foundProps = (eventId: string, ctx: ViewContext) =>
  ctx.foundEvent === eventId
    ? ({
        "data-found-event": "",
        tabIndex: -1,
      } as const)
    : {};
const FOUND = "outline-0 focus:outline-2 focus:outline-ring focus:z-10";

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
  const scroller = useRef<HTMLDivElement>(null);
  const first = days[0];
  const focused = useRef<string | undefined>(undefined);
  // A search result for an event: scroll to it and focus it, once.
  useEffect(() => {
    const id = ctx.foundEvent;
    if (!id || focused.current === id) return;
    const el =
      scroller.current?.querySelector<HTMLElement>("[data-found-event]");
    if (!el) return;
    focused.current = id;
    el.scrollIntoView({ block: "center", inline: "center" });
    el.focus({ preventScroll: true });
  }, [ctx.foundEvent, byDay]);
  // On a phone the week opens with the current day in the middle (the first
  // day when the week does not hold today). Nothing to do when it all fits.
  useLayoutEffect(() => {
    const el = scroller.current;
    const cell = el?.querySelector<HTMLElement>(`[data-day="${today}"]`);
    if (!el || !cell || el.scrollWidth <= el.clientWidth) return;
    const left =
      cell.getBoundingClientRect().left -
      el.getBoundingClientRect().left +
      el.scrollLeft -
      GUTTER_PX;
    el.scrollLeft = Math.max(
      0,
      left - (el.clientWidth - GUTTER_PX - cell.offsetWidth) / 2,
    );
    // The week changes with its first day.
  }, [first, today]);
  // Overlapping events sit side by side: a day gets at least 7rem per lane, so
  // every title stays readable (the grid scrolls inside its frame if needed).
  const lanesOf = (day: string) =>
    Math.max(
      1,
      ...(byDay.get(day) ?? [])
        .filter((s) => !s.occ.allDay)
        .map((s) => s.lanes),
    );
  const columns = `3rem ${days
    .map((day) => `minmax(${lanesOf(day) * 7}rem, 1fr)`)
    .join(" ")}`;
  // The 7rem floor only applies to a day with overlapping events; any other
  // day is a plain third, so three whole days fit at 360 and 390 px.
  const phoneTracks = days.map((day) =>
    lanesOf(day) > 1 ? `max(${lanesOf(day) * 7}rem, var(--col))` : "var(--col)",
  );
  const phoneColumns =
    days.length > 1 ? `3rem ${phoneTracks.join(" ")}` : columns;
  const frame = {
    "--cols": columns,
    "--pcols": phoneColumns,
    "--col": `calc((100cqw - 3rem) / ${PHONE_DAYS})`,
    "--pwidth": `calc(3rem + ${phoneTracks.join(" + ")})`,
  } as CSSProperties;
  const text = (day: string, options: object) =>
    new Intl.DateTimeFormat(ctx.locale, { timeZone: "UTC", ...options }).format(
      naiveMs(parseDayKey(day)),
    );
  return (
    <div
      ref={scroller}
      className="@container snap-x snap-mandatory overflow-x-auto scroll-pl-12 border-t"
      style={frame}
    >
      <div
        className={cn(
          days.length > 1 &&
            "relative min-w-[36rem] max-md:w-[var(--pwidth)] max-md:min-w-0",
        )}
      >
        <div className={cn("grid border-b text-xs", gridColumns)}>
          <div className="sticky left-0 z-10 bg-background" />
          {days.map((day) => {
            const allDay = (byDay.get(day) ?? []).filter((s) => s.occ.allDay);
            return (
              <div
                key={day}
                data-day={day}
                className="min-w-0 snap-start border-l p-2"
              >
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
                        {...foundProps(segment.occ.eventId, ctx)}
                        className={cn(
                          FOUND,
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
          className={cn("grid", gridColumns)}
          style={{ height: `${24 * HOUR_PX}px` }}
        >
          <ol
            aria-hidden="true"
            className="sticky left-0 z-10 bg-background text-xs text-muted-foreground"
          >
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
              className="relative snap-start border-l"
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
                    {...foundProps(segment.occ.eventId, ctx)}
                    className={cn(
                      FOUND,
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
