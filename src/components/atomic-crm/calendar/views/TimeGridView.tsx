import { useTranslate } from "ra-core";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { cn } from "@/lib/utils";
import { DEFAULT_SLOT_HOUR, type MailSlot } from "../editor/mailEvent";
import type { MailDragPayload } from "../../mail/dragPayload";
import { EventLabel, EventOpenButton } from "./EventLabel";
import { hourAtOffset, mailDropProps } from "./mailDrop";
import { toneOf, type ViewContext } from "./viewContext";
import { clockText } from "./dragMath";
import { nowMinutes, openingMinute, type Segment } from "./layout";
import type { Occurrence } from "./recurrence";
import { useEventDrag, type DragPreview } from "./useEventDrag";
import { useRangeCreate, type CreatedRange } from "./useRangeCreate";
import { naiveMs, parseDayKey } from "./zonedTime";

/**
 * Wide screens use `--cols`: the hour gutter, then one equal column per day, so
 * the whole week fits whatever the overlaps. A phone uses `--pcols`: three days
 * across (`--col`, a third of the width left of the hour gutter), at least 7rem
 * per lane for a crowded day.
 */
const gridColumns = "grid-cols-[var(--cols)] max-md:grid-cols-[var(--pcols)]";

const HOUR_PX = 48;
/** An event is never drawn shorter than this, so its single-line title stays readable. */
const MIN_EVENT_PX = 24;
/** Events shorter than this (minutes) show their title alone on one line. */
const SHORT_EVENT_MIN = 60;
/** Width of the hour gutter, in px (3rem). */
const GUTTER_PX = 48;
/** Days in view at once on a phone: the rest scrolls sideways, snapped to a day. */
const PHONE_DAYS = 3;
/** The grid opens this many minutes above the first event or the current time. */
const OPEN_LEAD_MIN = 30;
/** The now line moves once a minute. */
const NOW_TICK_MS = 60_000;

/** Marks the searched-for event so that it can be scrolled to and focused. */
const foundProps = (eventId: string, ctx: ViewContext) =>
  ctx.foundEvent === eventId
    ? ({
        "data-found-event": "",
        tabIndex: -1,
      } as const)
    : {};
const FOUND = "outline-0 focus:outline-2 focus:outline-ring focus:z-10";
/** A movable event: grab cursor, no text selection, no long-press callout on iOS. The resize handle straddles the bottom edge on phones, so nothing clips it. */
const DRAGGABLE =
  "cursor-grab select-none [-webkit-touch-callout:none] max-md:overflow-visible";
/** An empty day column that creates by dragging: no text selection, no long-press callout on iOS. */
const CREATABLE = "select-none [-webkit-touch-callout:none]";

const isShort = (segment: Segment) =>
  segment.endMin - segment.startMin < SHORT_EVENT_MIN;

/** The range of a move or of a new event being dragged, drawn until the pointer is released. */
const Ghost = ({ preview }: { preview: DragPreview }) => (
  <li
    aria-hidden="true"
    data-drag-ghost=""
    className="pointer-events-none absolute inset-x-0.5 z-30 overflow-hidden rounded-lg bg-primary px-1.5 py-0.5 text-xs leading-tight text-primary-foreground shadow-md"
    style={{
      top: (preview.startMin / 60) * HOUR_PX,
      height: Math.max(
        14,
        ((preview.endMin - preview.startMin) / 60) * HOUR_PX,
      ),
    }}
  >
    <span className="tabular-nums">{`${clockText(preview.startMin)} - ${clockText(preview.endMin)}`}</span>
  </li>
);

/** Hours down the side, one column per day; the week and the day view. */
export const TimeGridView = ({
  days,
  today,
  byDay,
  ctx,
  onOpenDay,
  onOpenEvent,
  onDropMail,
  movable,
  onMoveEvent,
  onCreateRange,
}: {
  days: string[];
  today: string;
  byDay: Map<string, Segment[]>;
  ctx: ViewContext;
  onOpenDay?: (day: string) => void;
  onOpenEvent: (occ: Occurrence) => void;
  /** A mail dropped on a day header (09:00) or on an hour of a day column. Without it nothing accepts a drop. */
  onDropMail?: (payload: MailDragPayload, slot: MailSlot) => void;
  /** Which events can be dragged and resized. Without it, and without `onMoveEvent`, none can. */
  movable?: (occ: Occurrence) => boolean;
  /** An event dropped on a new slot or resized: the new instants, in 15 minute steps. */
  onMoveEvent?: (
    occ: Occurrence,
    next: { startMs: number; endMs: number },
  ) => void;
  /** A range dragged over an empty part of a day column: the day and the minutes, in 15 minute steps. Without it the empty grid creates nothing. */
  onCreateRange?: (range: CreatedRange) => void;
}) => {
  const translate = useTranslate();
  const drag = useEventDrag({
    hourPx: HOUR_PX,
    zone: ctx.zone,
    movable,
    onMove: onMoveEvent,
  });
  const create = useRangeCreate({ hourPx: HOUR_PX, onCreate: onCreateRange });
  const scroller = useRef<HTMLDivElement>(null);
  const first = days[0];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), NOW_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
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
  // The hour grid opens on the current time (when the view holds today), else
  // on the first event, else on 08:00. It opens again once, when the events of
  // the period arrive; after that the user's own scrolling is left alone.
  const opened = useRef<{ key: string; timed: boolean } | undefined>(undefined);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const key = `${first}/${days.length}`;
    const timed = days.some((day) =>
      (byDay.get(day) ?? []).some((s) => !s.occ.allDay),
    );
    if (opened.current?.key === key && (opened.current.timed || !timed)) return;
    opened.current = { key, timed };
    const minute = openingMinute(
      days,
      byDay,
      today,
      nowMinutes(Date.now(), ctx.zone),
    );
    el.scrollTop = (Math.max(0, minute - OPEN_LEAD_MIN) / 60) * HOUR_PX;
  }, [days, byDay, first, today, ctx.zone]);
  // On a phone a day with overlapping events gets at least 7rem per lane, so
  // every title stays readable (the grid scrolls sideways inside its frame).
  const lanesOf = (day: string) =>
    Math.max(
      1,
      ...(byDay.get(day) ?? [])
        .filter((s) => !s.occ.allDay)
        .map((s) => s.lanes),
    );
  const columns = `3rem repeat(${days.length}, minmax(0, 1fr))`;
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
  const allDayOf = (day: string) =>
    (byDay.get(day) ?? []).filter((s) => s.occ.allDay);
  const nowMin = nowMinutes(now, ctx.zone);
  const dropOn = (day: string, hourAt: (y: number) => number) =>
    onDropMail
      ? mailDropProps((payload, offset) =>
          onDropMail(payload, { day, hour: hourAt(offset.y) }),
        )
      : {};
  return (
    <div
      ref={scroller}
      className="@container max-h-[calc(100dvh-16rem)] min-h-80 snap-x snap-mandatory overflow-x-auto overflow-y-auto scroll-pl-12 border-t"
      style={frame}
    >
      <div
        className={cn(days.length > 1 && "relative max-md:w-[var(--pwidth)]")}
      >
        <div className="sticky top-0 z-20 bg-background">
          <div className={cn("grid border-b text-xs", gridColumns)}>
            <div className="sticky left-0 z-10 bg-background" />
            {days.map((day) => (
              <div
                key={day}
                data-day={day}
                {...dropOn(day, () => DEFAULT_SLOT_HOUR)}
                className="min-w-0 snap-start border-l p-2 data-[mail-over]:bg-act"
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
                        "inline-flex size-7 items-center justify-center rounded-full text-[13px] font-medium tabular-nums outline-0 hover:bg-act focus-visible:outline-2 focus-visible:outline-ring max-md:size-11",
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
              </div>
            ))}
          </div>
          <div
            data-all-day-row=""
            className={cn("grid border-b text-xs", gridColumns)}
          >
            <div className="sticky left-0 z-10 flex items-center bg-background px-1 text-[10px] leading-tight text-muted-foreground">
              {translate("crm.calendar.all_day")}
            </div>
            {days.map((day) => (
              <div
                key={day}
                className="min-h-8 min-w-0 snap-start border-l p-1"
              >
                {allDayOf(day).length > 0 ? (
                  <ul
                    aria-label={`${translate("crm.calendar.all_day")}, ${text(day, { dateStyle: "full" })}`}
                    className="space-y-1"
                  >
                    {allDayOf(day).map((segment) => (
                      <li
                        key={segment.occ.key}
                        {...foundProps(segment.occ.eventId, ctx)}
                        className={cn(
                          FOUND,
                          "rounded-md text-xs",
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
                            untitled={translate("crm.calendar.untitled")}
                          />
                        </EventOpenButton>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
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
              {...dropOn(day, (y) => hourAtOffset(y, HOUR_PX))}
              {...create.createProps(day)}
              data-day-col={day}
              className={cn(
                "relative snap-start border-l data-[mail-over]:bg-act",
                create.canCreate && CREATABLE,
              )}
              style={{
                backgroundImage:
                  "repeating-linear-gradient(to bottom, transparent 0, transparent calc(3rem - 1px), var(--border) calc(3rem - 1px), var(--border) 3rem)",
              }}
            >
              {day === today ? (
                <li
                  aria-hidden="true"
                  data-now-line=""
                  className="pointer-events-none absolute inset-x-0 z-[5] h-0.5 -translate-y-1/2 bg-destructive"
                  style={{ top: (nowMin / 60) * HOUR_PX }}
                >
                  <span className="absolute left-0 top-1/2 size-2 -translate-y-1/2 rounded-full bg-destructive" />
                </li>
              ) : null}
              {(byDay.get(day) ?? [])
                .filter((s) => !s.occ.allDay)
                .map((segment) => (
                  <li
                    key={`${segment.occ.key}/${day}`}
                    data-event=""
                    title={segment.occ.title}
                    {...foundProps(segment.occ.eventId, ctx)}
                    {...drag.moveProps(segment, day)}
                    className={cn(
                      FOUND,
                      "absolute min-w-0 overflow-hidden rounded-lg text-xs leading-tight ring-1 ring-card max-md:min-h-11",
                      toneOf(ctx, segment.occ.calendarId).chip,
                      drag.canMove(segment.occ) && DRAGGABLE,
                      drag.preview?.key === segment.occ.key && "opacity-40",
                    )}
                    style={{
                      top: (segment.startMin / 60) * HOUR_PX,
                      height: Math.max(
                        MIN_EVENT_PX,
                        ((segment.endMin - segment.startMin) / 60) * HOUR_PX,
                      ),
                      left: `${(segment.lane / segment.lanes) * 100}%`,
                      width: `${100 / segment.lanes}%`,
                    }}
                  >
                    <EventOpenButton
                      occ={segment.occ}
                      onOpen={onOpenEvent}
                      untitled={translate("crm.calendar.untitled")}
                      className="absolute inset-0 overflow-hidden"
                    >
                      <EventLabel
                        occ={segment.occ}
                        ctx={ctx}
                        chip
                        wrap={!isShort(segment)}
                        showTime={!isShort(segment)}
                        untitled={translate("crm.calendar.untitled")}
                      />
                    </EventOpenButton>
                    {drag.canMove(segment.occ) ? (
                      <span
                        data-resize-handle=""
                        title={translate("crm.calendar.move.resize")}
                        {...drag.resizeProps(segment, day)}
                        className="absolute inset-x-0 bottom-0 z-[1] flex h-2 cursor-ns-resize items-end justify-center max-md:-bottom-[22px] max-md:h-11 max-md:items-center"
                      >
                        <span
                          aria-hidden="true"
                          className="mb-0.5 h-0.5 w-6 rounded-full bg-current opacity-40 max-md:mb-0"
                        />
                      </span>
                    ) : null}
                  </li>
                ))}
              {[drag.preview, create.preview].map((preview) =>
                preview?.day === day ? (
                  <Ghost key={preview.key} preview={preview} />
                ) : null,
              )}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
};
