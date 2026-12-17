import { addDays, startOfToday } from "date-fns";

import { isDueToday, isOverdue } from "../tasks/tasksPredicate";
import type { Task } from "../types";

/** Open tasks split into the two groups the cockpit shows: late first, then due today. */
export const splitCockpitTasks = (tasks: Task[]) => {
  const overdue = tasks.filter((task) => isOverdue(task.due_date));
  const today = tasks.filter(
    (task) => task.due_date && isDueToday(task.due_date),
  );
  return { overdue, today };
};

/**
 * New due date when a task is postponed by `days`: counted from its due date,
 * or from today when that is already past, so the task always leaves the
 * cockpit's current groups.
 */
export const postponedDueDate = (
  task: Pick<Task, "due_date">,
  days: number,
): string => {
  const due = new Date(task.due_date);
  const base = due > startOfToday() ? due : startOfToday();
  return addDays(base, days).toISOString();
};
