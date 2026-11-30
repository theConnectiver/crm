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
}: {
  occ: Occurrence;
  ctx: ViewContext;
  untitled: string;
  showTime?: boolean;
  chip?: boolean;
}) => (
  <span
    className={cn(
      "flex items-baseline gap-1 min-w-0",
      occ.status === "cancelled" && "line-through opacity-70",
    )}
  >
    {chip ? null : (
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
