import { AlertTriangle, Clock } from "lucide-react";
import { useTranslate, useUpdate } from "ra-core";

import { IconAction, IconActionLink } from "../misc/IconAction";
import { postponedDueDate } from "./cockpitTasks";
import type { Contact, Task } from "../types";

export type CockpitGroup = "overdue" | "today";

/** Short French date shown in a row, e.g. "12 déc.". */
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/**
 * One task of the cockpit with its four icon actions. Status is carried by the
 * icon and the label, not only by colour. `onAnnounce` feeds the live region
 * of the cockpit after a change.
 */
export const CockpitTaskRow = ({
  task,
  contact,
  group,
  onAnnounce,
}: {
  task: Task;
  contact?: Contact;
  group: CockpitGroup;
  onAnnounce: (message: string) => void;
}) => {
  const translate = useTranslate();
  const [update, { isPending }] = useUpdate<Task>();
  const isOverdueGroup = group === "overdue";
  const StatusIcon = isOverdueGroup ? AlertTriangle : Clock;
  const statusLabel = translate(
    isOverdueGroup ? "crm.home.cockpit.overdue" : "crm.home.cockpit.today",
  );
  const fullName = contact
    ? `${contact.first_name} ${contact.last_name}`.trim()
    : "";

  const postpone = (days: number) =>
    update(
      "tasks",
      {
        id: task.id,
        data: { due_date: postponedDueDate(task, days) },
        previousData: task,
      },
      {
        onSuccess: (updated: Task) =>
          onAnnounce(
            translate("crm.home.cockpit.postponed_announce", {
              task: task.text,
              date: shortDate(updated.due_date),
            }),
          ),
        onError: () => onAnnounce(translate("crm.home.cockpit.update_failed")),
      },
    );

  const markDone = () =>
    update(
      "tasks",
      {
        id: task.id,
        data: { done_date: new Date().toISOString() },
        previousData: task,
      },
      {
        onSuccess: () =>
          onAnnounce(
            translate("crm.home.cockpit.done_announce", { task: task.text }),
          ),
        onError: () => onAnnounce(translate("crm.home.cockpit.update_failed")),
      },
    );

  return (
    <li className="flex flex-col gap-2 rounded-xl px-3 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span
            className={
              isOverdueGroup
                ? "inline-flex items-center gap-1 rounded-full bg-error-soft px-2 py-0.5 text-xs font-medium text-error"
                : "inline-flex items-center gap-1 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning"
            }
          >
            <StatusIcon aria-hidden="true" className="size-3.5" />
            {statusLabel}
            {task.due_date ? ` · ${shortDate(task.due_date)}` : null}
          </span>
          <span className="truncate font-medium">{task.text}</span>
        </span>
        {fullName ? (
          <span className="truncate text-sm text-muted-foreground">
            {fullName}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <IconAction
          action="taskDone"
          label={`${translate("crm.home.cockpit.done")} : ${task.text}`}
          disabled={isPending}
          variant="outline"
          onClick={markDone}
          className="text-brand-strong"
        />
        <IconAction
          action="snooze"
          label={`${translate("crm.home.cockpit.postpone_day")} : ${task.text}`}
          disabled={isPending}
          onClick={() => postpone(1)}
        />
        <IconAction
          action="postponeWeek"
          label={`${translate("crm.home.cockpit.postpone_week")} : ${task.text}`}
          disabled={isPending}
          onClick={() => postpone(7)}
        />
        <IconActionLink
          action="open"
          label={`${translate("crm.home.cockpit.open")} : ${task.text}`}
          to={`/contacts/${task.contact_id}/show`}
        />
      </div>
    </li>
  );
};
