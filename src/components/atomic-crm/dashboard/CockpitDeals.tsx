import { AlertTriangle, CircleDashed } from "lucide-react";
import { useTranslate } from "ra-core";
import { useId } from "react";

import { Link } from "react-router";

import { IconActionLink } from "../misc/IconAction";
import type { Deal } from "../types";

export type DealToAct = { deal: Deal; reason: "overdue" | "missing" };

/** Short French date, e.g. "12 déc.". */
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Open deals whose next step is late or not planned, each one click from its page. */
export const CockpitDeals = ({
  items,
  total = items.length,
}: {
  items: DealToAct[];
  /** True number of deals to act on (the list shows only the first few). */
  total?: number;
}) => {
  const translate = useTranslate();
  const headingId = useId();
  if (items.length === 0 && total === 0) return null;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h3
        id={headingId}
        className="px-3 text-sm font-medium text-muted-foreground"
      >
        {translate("crm.home.cockpit.deals")} ({total})
      </h3>
      <ul className="flex flex-col">
        {items.map(({ deal, reason }) => {
          const Icon = reason === "overdue" ? AlertTriangle : CircleDashed;
          return (
            <li
              key={deal.id}
              className="flex items-center gap-2 rounded-xl px-3 py-3"
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span
                  className={
                    reason === "overdue"
                      ? "inline-flex items-center gap-1 rounded-full bg-error-soft px-2 py-0.5 text-xs font-medium text-error"
                      : "inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning"
                  }
                >
                  <Icon aria-hidden="true" className="size-3.5" />
                  {reason === "overdue" && deal.expected_closing_date
                    ? translate("crm.home.cockpit.deal_overdue", {
                        date: shortDate(deal.expected_closing_date),
                      })
                    : translate("crm.home.cockpit.deal_missing")}
                </span>
                <span className="truncate font-medium">{deal.name}</span>
              </div>
              <IconActionLink
                action="open"
                label={`${translate("crm.home.cockpit.open")} : ${deal.name}`}
                to={`/deals/${deal.id}/show`}
              />
            </li>
          );
        })}
      </ul>
      {total > items.length ? (
        <Link
          to="/deals"
          className="inline-flex min-h-11 items-center px-3 text-sm underline"
        >
          {translate("crm.home.cockpit.view_all")}
        </Link>
      ) : null}
    </section>
  );
};
