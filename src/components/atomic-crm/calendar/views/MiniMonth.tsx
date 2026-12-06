import { useTranslate } from "ra-core";
import { ChipGrid, type Chip } from "@/components/ui/date-time-chip-grid";
import { IconAction } from "../../misc/IconAction";
import { addDays, naiveMs, parseDayKey, weekdayOf } from "./zonedTime";

const format = (locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
const at = (key: string) => naiveMs(parseDayKey(key));

/**
 * The month of the open day, Monday first. A day opens that day in the
 * current view; the two arrows move by a month. Roving focus comes from
 * `ChipGrid` (one Tab stop). Chips are 32 px high on a computer and 44 px on a
 * phone, a column wide.
 */
export const MiniMonth = ({
  anchor,
  today,
  locale,
  onPick,
  onMove,
}: {
  anchor: string;
  today: string;
  locale: string;
  onPick: (day: string) => void;
  onMove: (direction: -1 | 1) => void;
}) => {
  const translate = useTranslate();
  const first = `${anchor.slice(0, 8)}01`;
  const month = first.slice(0, 7);
  const lead = weekdayOf(first);
  const monday = addDays(first, -lead);
  const title = format(locale, { month: "long", year: "numeric" }).format(
    at(first),
  );
  const chips: Chip[] = Array.from({ length: 31 }, (_, i) => addDays(first, i))
    .filter((day) => day.startsWith(month))
    .map((day) => ({
      key: day,
      label: (
        <span
          className={
            day === today ? "font-bold underline underline-offset-4" : undefined
          }
        >
          {Number(day.slice(8))}
        </span>
      ),
      ariaLabel: translate("crm.calendar.mini_go_to", {
        day: Number(day.slice(8)),
        month: format(locale, { month: "long" }).format(at(day)),
      }),
      pressed: day === anchor,
      onPick: () => onPick(day),
    }));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold first-letter:uppercase">
          {title}
        </span>
        <div className="flex items-center gap-1">
          <IconAction
            action="previousMonth"
            label={translate("crm.calendar.mini_previous")}
            onClick={() => onMove(-1)}
          />
          <IconAction
            action="nextMonth"
            label={translate("crm.calendar.mini_next")}
            onClick={() => onMove(1)}
          />
        </div>
      </div>
      <ol
        aria-hidden="true"
        className="grid grid-cols-7 text-center text-xs text-muted-foreground"
      >
        {Array.from({ length: 7 }, (_, i) => (
          <li key={i} className="first-letter:uppercase">
            {format(locale, { weekday: "narrow" }).format(
              at(addDays(monday, i)),
            )}
          </li>
        ))}
      </ol>
      <ChipGrid
        chips={chips}
        columns={7}
        lead={lead}
        label={title}
        chipClassName="h-8 w-full text-sm max-md:h-11"
      />
    </div>
  );
};
