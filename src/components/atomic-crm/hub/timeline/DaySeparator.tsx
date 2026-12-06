import { useLocaleState, useTranslate } from "ra-core";

import { dayLabel } from "./timelineFormat";

/** A quiet pill with the day, centred between two groups of bubbles. */
export const DaySeparator = ({ ts }: { ts: number }) => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const label = dayLabel(ts, new Date(), locale, translate);
  return (
    <div
      role="separator"
      aria-label={label}
      className="flex justify-center py-1"
    >
      <span className="rounded-full bg-act px-3 py-1 text-xs font-medium text-muted-foreground">
        {label}
      </span>
    </div>
  );
};
