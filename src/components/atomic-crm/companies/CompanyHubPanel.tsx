import { useQuery } from "@tanstack/react-query";
import { useLocaleState, useTranslate } from "ra-core";
import { Link } from "react-router";

import { getCompanyHub } from "./companyHubApi";
import type { TimelineItem } from "../hub/timeline/timelineApi";

const text = (item: TimelineItem, key: string): string => {
  const v = (item as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
};

/** What identifies the row besides its kind: a subject, a title or a name. */
const labelOf = (item: TimelineItem): string =>
  text(item, "subject") ||
  text(item, "title") ||
  text(item, "name") ||
  text(item, "text");

/** Mail counts and the merged timeline of a company's people (CRM-3). */
export const CompanyHubPanel = ({ companyId }: { companyId: number }) => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { data, isPending, isError } = useQuery({
    queryKey: ["company-hub", companyId],
    queryFn: () => getCompanyHub(companyId),
  });
  if (isPending) return null;
  if (isError)
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        {translate("resources.companies.hub.error")}
      </p>
    );
  if (!data) return null;
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <section
      aria-labelledby="company-hub-title"
      className="mb-4 flex flex-col gap-2"
    >
      <h2 id="company-hub-title" className="text-base font-semibold">
        {translate("resources.companies.hub.title")}
      </h2>
      <p className="text-sm text-muted-foreground" data-testid="hub-mail-count">
        {data.mailCount === 0
          ? translate("resources.companies.hub.mail_count_zero")
          : translate("resources.companies.hub.mail_count", {
              smart_count: data.mailCount,
            })}
      </p>
      {data.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {translate("resources.companies.hub.empty")}
        </p>
      ) : (
        <ul className="flex flex-col">
          {data.items.map((item) => (
            <li
              key={`${item.kind}:${item.id}`}
              className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl px-3 py-2 text-sm hover:bg-muted/60"
            >
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand-strong">
                {translate(`resources.companies.hub.kind.${item.kind}`)}
              </span>
              {item.kind === "deal" ? (
                <Link
                  to={`/deals/${String(item["dealId"])}/show`}
                  className="min-w-0 flex-1 truncate font-medium"
                >
                  {labelOf(item)}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate">{labelOf(item)}</span>
              )}
              <time
                dateTime={new Date(item.ts).toISOString()}
                className="text-xs text-muted-foreground"
              >
                {date.format(new Date(item.ts))}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
