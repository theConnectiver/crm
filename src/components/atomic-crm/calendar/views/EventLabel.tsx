import type { ReactNode } from "react";
import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";
import type { Occurrence } from "./recurrence";
import { timeText, toneOf, type ViewContext } from "./viewContext";

/**
 * Time (unless all-day) and title. A `chip` sits on the calendar's pastel
 * colour; otherwise the colour shows as a dot.
 */
export const EventLabel = ({
  occ,
  ctx,
  untitled,
  showTime = true,
  chip = false,
  wrap = false,
  dot = true,
}: {
  occ: Occurrence;
  ctx: ViewContext;
  untitled: string;
  showTime?: boolean;
  chip?: boolean;
  /** Let a long title run over several lines instead of cutting it. */
  wrap?: boolean;
  /** Show the calendar colour dot when not a chip. */
  dot?: boolean;
}) =>
  wrap ? (
    <span
      className={cn(
        "block min-w-0 break-words",
        occ.status === "cancelled" && "line-through opacity-70",
      )}
    >
      {showTime && !occ.allDay ? (
        <span className="block tabular-nums opacity-75">
          {timeText(occ.startMs, ctx)}
        </span>
      ) : null}
      <span>{occ.title || untitled}</span>
    </span>
  ) : (
    <span
      className={cn(
        "flex items-baseline gap-1 min-w-0",
        occ.status === "cancelled" && "line-through opacity-70",
      )}
    >
      {chip || !dot ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 rounded-full self-center",
            toneOf(ctx, occ.calendarId).dot,
          )}
        />
      )}
      {showTime && !occ.allDay ? (
        <span
          className={cn(
            "tabular-nums shrink-0",
            chip ? "opacity-75" : "text-muted-foreground",
          )}
        >
          {timeText(occ.startMs, ctx)}
        </span>
      ) : null}
      <span className="truncate">{occ.title || untitled}</span>
    </span>
  );

/**
 * The tap target of an event: a button around its label. The padding lives on
 * the button (not on the chip) so the one focus outline hugs the chip. On a
 * phone it is at least 44 px high.
 */
export const EventOpenButton = ({
  occ,
  onOpen,
  untitled,
  className,
  children,
}: {
  occ: Occurrence;
  onOpen: (occ: Occurrence) => void;
  untitled: string;
  className?: string;
  children: ReactNode;
}) => {
  const translate = useTranslate();
  return (
    <button
      type="button"
      aria-label={translate("crm.calendar.detail.open", {
        title: occ.title || untitled,
      })}
      onClick={() => onOpen(occ)}
      className={cn(
        "block w-full min-w-0 rounded px-1.5 py-0.5 text-left outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </button>
  );
};
