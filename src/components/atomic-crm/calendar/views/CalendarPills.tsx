import { useTranslate } from "ra-core";
import { useId } from "react";
import { cn } from "@/lib/utils";
import type { CalendarInfo } from "./calendarApi";
import type { Tone } from "./tones";

/**
 * "Mes agendas": one coloured pill per calendar. A pill is a toggle
 * (`aria-pressed`): shown = the calendar's pastel colour, hidden = outline
 * only. 32 px high on a computer, 44 px on a phone; one focus outline on the
 * pill itself.
 */
export const CalendarPills = ({
  calendars,
  names,
  tones,
  hidden,
  onToggle,
}: {
  calendars: CalendarInfo[];
  names: Record<string, string>;
  tones: Record<string, Tone>;
  hidden: ReadonlySet<string>;
  onToggle: (calendarId: string) => void;
}) => {
  const translate = useTranslate();
  const titleId = useId();
  return (
    <div className="flex flex-col gap-2">
      <p
        id={titleId}
        className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
      >
        {translate("crm.calendar.my_calendars")}
      </p>
      <div
        role="group"
        aria-labelledby={titleId}
        className="flex flex-wrap gap-2"
      >
        {calendars.map((calendar) => {
          const shown = !hidden.has(calendar.id);
          const tone = tones[calendar.id];
          return (
            <button
              key={calendar.id}
              type="button"
              aria-pressed={shown}
              onClick={() => onToggle(calendar.id)}
              className={cn(
                "inline-flex h-8 max-w-full min-w-0 items-center gap-2 rounded-full border px-3 text-sm font-medium outline-0 transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-md:h-11 max-md:px-4",
                shown
                  ? cn("border-transparent", tone?.chip)
                  : "border-input bg-transparent text-muted-foreground",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "size-2.5 shrink-0 rounded-full",
                  shown ? tone?.dot : "bg-muted-foreground/40",
                )}
              />
              <span className="min-w-0 truncate">{names[calendar.id]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
