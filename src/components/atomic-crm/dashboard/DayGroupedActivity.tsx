import { keepPreviousData } from "@tanstack/react-query";
import { isToday, isYesterday, startOfDay } from "date-fns";
import {
  Building2,
  Briefcase,
  History,
  NotebookText,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useGetList, useLocaleState, useTranslate } from "ra-core";
import { useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ActivityItem } from "../activity/ActivityLogIterator";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import type { Activity } from "../types";
import { COMPANY_CREATED, CONTACT_CREATED, DEAL_CREATED } from "../consts";

const ICON_BY_TYPE: Record<string, LucideIcon> = {
  [COMPANY_CREATED]: Building2,
  [CONTACT_CREATED]: UserRound,
  [DEAL_CREATED]: Briefcase,
};

const PAGE = 20;

type DayGroup = { day: Date; items: Activity[] };

// The list is sorted newest first, so the rows of one day are next to each other.
const groupByDay = (items: Activity[]): DayGroup[] =>
  items.reduce<DayGroup[]>((groups, item) => {
    const day = startOfDay(new Date(item.date));
    const last = groups[groups.length - 1];
    return last && last.day.getTime() === day.getTime()
      ? [
          ...groups.slice(0, -1),
          { day: last.day, items: [...last.items, item] },
        ]
      : [...groups, { day, items: [item] }];
  }, []);

/**
 * The latest activity, one heading per day ("Aujourd'hui", "Hier", then the
 * weekday and date) and under it the usual activity rows, each with its avatar.
 * More rows load 20 at a time.
 */
export const DayGroupedActivity = () => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const [perPage, setPerPage] = useState(PAGE);
  const { data, total, isPending, error, refetch } = useGetList<Activity>(
    "activity_log",
    {
      pagination: { page: 1, perPage },
      sort: { field: "date", order: "DESC" },
    },
    { placeholderData: keepPreviousData },
  );

  if (isPending) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        {[0, 1, 2].map((index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    );
  }
  if (error && !data?.length) {
    return <ErrorState error={error} onRetry={() => void refetch()} />;
  }
  if (!data?.length) {
    return (
      <EmptyState
        icon={History}
        headingLevel={3}
        title={translate("crm.home.no_activity")}
        hint={translate("crm.home.no_activity_hint")}
      />
    );
  }

  const dayLabel = (day: Date) =>
    isToday(day)
      ? translate("crm.home.today")
      : isYesterday(day)
        ? translate("crm.home.yesterday")
        : new Intl.DateTimeFormat(locale, {
            weekday: "long",
            day: "numeric",
            month: "long",
          }).format(day);

  return (
    <div className="flex flex-col gap-6">
      {groupByDay(data).map((group) => (
        <div key={group.day.getTime()}>
          <h3 className="mb-3 text-xs font-semibold text-muted-foreground">
            {dayLabel(group.day)}
          </h3>
          <ol className="relative flex flex-col gap-4 before:absolute before:top-3 before:bottom-3 before:left-4 before:w-px before:bg-border">
            {group.items.map((activity) => {
              const Icon = ICON_BY_TYPE[activity.type] ?? NotebookText;
              return (
                <li key={activity.id} className="relative flex gap-3">
                  <span
                    aria-hidden="true"
                    className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground"
                  >
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <ActivityItem activity={activity} />
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      {total != null && data.length < total ? (
        <div className="flex justify-center">
          <IconAction
            action="loadMore"
            variant="outline"
            label={translate("crm.common.load_more")}
            onClick={() => setPerPage(perPage + PAGE)}
          />
        </div>
      ) : null}
    </div>
  );
};
