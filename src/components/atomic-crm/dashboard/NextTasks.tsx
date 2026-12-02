import { useGetList, useGetMany, useTranslate } from "ra-core";
import { Link } from "react-router";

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
      <p className="text-sm text-muted-foreground">
        {translate("crm.home.no_tasks")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col">
      {next.map((task) => {
        const contact = contacts?.find((c) => c.id === task.contact_id);
        return (
          <li key={task.id}>
            <Link
              to={`/contacts/${task.contact_id}/show`}
              className="flex min-h-11 flex-col justify-center gap-0.5 rounded-md px-3 py-2 text-sm hover:bg-muted outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <span>{task.text}</span>
              <span className="text-muted-foreground">
                {[
                  task.due_date &&
                    new Date(task.due_date).toLocaleDateString("fr-FR"),
                  contact && `${contact.first_name} ${contact.last_name}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </Link>
          </li>
        );
      })}
      <li>
        <Link
          to="/tasks"
          className="flex min-h-11 items-center rounded-md px-3 py-2 text-sm underline outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {translate("crm.home.all_tasks")}
        </Link>
      </li>
    </ul>
  );
};
