import { useTranslate } from "ra-core";

import { TasksListContent } from "../tasks/TasksListContent";

/** The `/tasks` screen, the same on desktop and phone. */
export const TasksPage = () => {
  const translate = useTranslate();
  return (
    <section>
      <h1 className="mb-4 text-[22px] font-semibold">
        {translate("crm.shell.items.tasks")}
      </h1>
      <TasksListContent />
    </section>
  );
};
