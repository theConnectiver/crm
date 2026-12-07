import { useTranslate } from "ra-core";

import { TasksListContent } from "./TasksListContent";

/**
 * The `/tasks` screen, the same on desktop and phone: the tasks grouped by due
 * date, narrowed by owner chips to the signed-in user's own ("Mes tâches", the
 * default) or showing everyone's. The "Nouvelle tâche" button is the one of the
 * top bar.
 */
export const TasksPage = () => {
  const translate = useTranslate();
  return (
    <section>
      <h1 className="text-[22px] font-semibold tracking-tight">
        {translate("crm.shell.items.tasks")}
      </h1>
      <div className="mt-4">
        <TasksListContent ownerChips />
      </div>
    </section>
  );
};
