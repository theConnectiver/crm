import { useMemo } from "react";
import { Link } from "react-router";
import { ErrorState } from "../misc/ErrorState";
import { type Identifier, useGetList, useTimeout, useTranslate } from "ra-core";
import { useIsMobile } from "@/hooks/use-mobile";

import { TaskListFilter } from "./TasksListFilter";
import { useMyUserId } from "./useMyUserId";
import {
  isBeforeFriday,
  isDone,
  isDueLater,
  isDueThisWeek,
  isDueToday,
  isDueTomorrow,
  isOverdue,
  isRecentlyDone,
} from "./tasksPredicate";

export const TasksListByDueDate = ({
  filterByContact,
  mine = false,
  emptyPlaceholder,
  pendingPlaceholder,
}: {
  filterByContact?: Identifier;
  /** Only the tasks the signed-in user owns (`owner_id`). */
  mine?: boolean;
  emptyPlaceholder?: React.ReactNode;
  pendingPlaceholder?: React.ReactNode;
}) => {
  const myId = useMyUserId();
  const isMobile = useIsMobile();
  const translate = useTranslate();

  const {
    data: tasks,
    total,
    isPending,
    error,
    refetch,
  } = useGetList(
    "tasks",
    {
      pagination: { page: 1, perPage: 1000 },
      sort: { field: "due_date", order: "ASC" },
      filter: {
        ...(filterByContact != null ? { contact_id: filterByContact } : {}),
        ...(mine ? { owner_id: myId } : {}),
      },
    },
    { enabled: !mine || myId != null },
  );

  const showContact = filterByContact == null;

  // A task just ticked off stays visible, in its own section, so it never
  // sits under "Overdue" or another due-date heading it no longer belongs to.
  const ongoingTasks = useMemo(
    () => tasks?.filter((task) => !isDone(task)) || [],
    [tasks],
  );

  const recentlyDoneTasks = useMemo(
    () => tasks?.filter((task) => isRecentlyDone(task)) || [],
    [tasks],
  );

  const overdueTasks = useMemo(
    () =>
      ongoingTasks?.filter((task) => {
        return isOverdue(task.due_date);
      }) || [],
    [ongoingTasks],
  );

  const dueTodayTasks = useMemo(
    () =>
      ongoingTasks?.filter((task) => {
        return isDueToday(task.due_date);
      }) || [],
    [ongoingTasks],
  );

  const dueTomorrowTasks = useMemo(
    () => ongoingTasks?.filter((task) => isDueTomorrow(task.due_date)) || [],
    [ongoingTasks],
  );

  const dueThisWeekTasks = useMemo(
    () => ongoingTasks?.filter((task) => isDueThisWeek(task.due_date)) || [],
    [ongoingTasks],
  );

  const dueLaterTasks = useMemo(
    () => ongoingTasks?.filter((task) => isDueLater(task.due_date)) || [],
    [ongoingTasks],
  );

  const oneSecondHasPassed = useTimeout(1000);

  if (isPending && oneSecondHasPassed) {
    return pendingPlaceholder ?? null;
  }

  if (isPending) {
    return null;
  }

  if (error) {
    return <ErrorState error={error} onRetry={() => void refetch()} />;
  }

  if (!ongoingTasks.length && !recentlyDoneTasks.length) {
    return emptyPlaceholder ?? null;
  }

  // The server holds more tasks than one page: say so, with the true total.
  const isTruncated = total != null && tasks != null && tasks.length < total;

  return (
    <div className="flex flex-col gap-4">
      {isTruncated && (
        <p
          role="status"
          className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
        >
          <span>
            {translate("crm.common.showing_of", {
              shown: tasks.length,
              total,
            })}
          </span>
          {filterByContact != null && (
            <Link className="font-medium underline" to="/tasks">
              {translate("crm.common.view_all")}
            </Link>
          )}
        </p>
      )}
      <TaskListFilter
        tasks={overdueTasks}
        title={translate("resources.tasks.filters.overdue")}
        showContact={showContact}
        isMobile={isMobile}
      />
      <TaskListFilter
        tasks={dueTodayTasks}
        title={translate("resources.tasks.filters.today")}
        showContact={showContact}
        isMobile={isMobile}
      />
      <TaskListFilter
        tasks={dueTomorrowTasks}
        title={translate("resources.tasks.filters.tomorrow")}
        showContact={showContact}
        isMobile={isMobile}
      />
      {(!filterByContact || (filterByContact && isBeforeFriday())) && (
        <TaskListFilter
          tasks={dueThisWeekTasks}
          title={translate("resources.tasks.filters.this_week")}
          showContact={showContact}
          isMobile={isMobile}
        />
      )}
      <TaskListFilter
        tasks={dueLaterTasks}
        title={translate("resources.tasks.filters.later")}
        showContact={showContact}
        isMobile={isMobile}
      />
      <TaskListFilter
        tasks={recentlyDoneTasks}
        title={translate("resources.tasks.filters.recently_done")}
        showContact={showContact}
        isMobile={isMobile}
      />
    </div>
  );
};
