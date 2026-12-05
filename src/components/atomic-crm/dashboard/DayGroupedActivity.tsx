import { keepPreviousData } from "@tanstack/react-query";
import { isToday, isYesterday, startOfDay } from "date-fns";
import { History } from "lucide-react";
import { useGetList, useLocaleState, useTranslate } from "ra-core";
import { Fragment, useState } from "react";

import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { ActivityItem } from "../activity/ActivityLogIterator";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState } from "../misc/ErrorState";
import { IconAction } from "../misc/IconAction";
import type { Activity } from "../types";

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
      <EmptyState icon={History} title={translate("crm.home.no_activity")} />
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
          <div className="space-y-4">
            {group.items.map((activity, index) => (
              <Fragment key={activity.id}>
                <ActivityItem activity={activity} />
                {index < group.items.length - 1 && <Separator />}
              </Fragment>
            ))}
          </div>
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
