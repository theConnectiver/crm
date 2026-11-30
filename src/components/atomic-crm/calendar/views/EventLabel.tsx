import { cn } from "@/lib/utils";
import type { Occurrence } from "./recurrence";
import { timeText, type ViewContext } from "./viewContext";

/** Time (unless all-day) and title, with the calendar's colour as a dot. */
export const EventLabel = ({
  occ,
  ctx,
  untitled,
  showTime = true,
}: {
  occ: Occurrence;
  ctx: ViewContext;
  untitled: string;
  showTime?: boolean;
}) => (
  <span
    className={cn(
      "flex items-baseline gap-1 min-w-0",
      occ.status === "cancelled" && "line-through text-muted-foreground",
    )}
  >
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full self-center"
      style={{ backgroundColor: ctx.colors[occ.calendarId] }}
    />
    {showTime && !occ.allDay ? (
      <span className="tabular-nums text-muted-foreground shrink-0">
        {timeText(occ.startMs, ctx)}
      </span>
    ) : null}
    <span className="truncate">{occ.title || untitled}</span>
  </span>
);
