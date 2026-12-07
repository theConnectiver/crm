import { ListTodo } from "lucide-react";
import { useGetList, useGetMany, useTranslate } from "ra-core";
import { Link } from "react-router";

import { EmptyState } from "../misc/EmptyState";
import { useMyUserId } from "../tasks/useMyUserId";
import type { Contact, Task } from "../types";

const COUNT = 5;

/** The signed-in user's open tasks due first, each linking to the contact it is about. */
export const NextTasks = () => {
  const translate = useTranslate();
  const myId = useMyUserId();
  const { data: tasks, isPending } = useGetList<Task>(
    "tasks",
    {
      pagination: { page: 1, perPage: 200 },
      sort: { field: "due_date", order: "ASC" },
      filter: { owner_id: myId },
    },
    { enabled: myId != null },
  );
  const next = (tasks ?? []).filter((task) => !task.done_date).slice(0, COUNT);
  const { data: contacts } = useGetMany<Contact>(
    "contacts",
    { ids: next.map((task) => task.contact_id) },
    { enabled: next.length > 0 },
  );

  if (myId == null || isPending) return null;
  if (!next.length) {
    return (
      <EmptyState
        icon={ListTodo}
        headingLevel={3}
        title={translate("crm.home.no_tasks")}
        hint={translate("crm.home.no_tasks_hint")}
      />
    );
  }
  const todayStart = new Date().setHours(0, 0, 0, 0);
  return (
    <ul className="flex flex-col gap-1">
      {next.map((task) => {
        const contact = contacts?.find((c) => c.id === task.contact_id);
        const fullName = contact
          ? `${contact.first_name} ${contact.last_name}`.trim()
          : "";
        const initials = contact
          ? `${contact.first_name?.charAt(0) ?? ""}${contact.last_name?.charAt(0) ?? ""}`.toUpperCase()
          : "";
        const due = task.due_date ? new Date(task.due_date) : null;
        const dueDay = due ? new Date(due).setHours(0, 0, 0, 0) : null;
        const tone =
          dueDay == null
            ? ""
            : dueDay < todayStart
              ? "bg-error/10 text-error"
              : dueDay === todayStart
                ? "bg-warning/15 text-warning"
                : "bg-muted text-muted-foreground";
        return (
          <li key={task.id}>
            <Link
              to={`/contacts/${task.contact_id}/show`}
              className="flex min-h-14 items-center gap-3 rounded-xl px-3 py-2 text-sm outline-0 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-medium text-brand-strong"
              >
                {initials || "·"}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{task.text}</span>
                {fullName ? (
                  <span className="truncate text-muted-foreground">
                    {fullName}
                  </span>
                ) : null}
              </span>
              {due ? (
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}
                >
                  {due.toLocaleDateString("fr-FR", {
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
