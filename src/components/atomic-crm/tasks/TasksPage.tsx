import { useTranslate } from "ra-core";
import { useState } from "react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { TasksListContent } from "./TasksListContent";

type Scope = "mine" | "all";

/**
 * The `/tasks` screen, the same on desktop and phone: the tasks grouped by due
 * date, narrowed to the signed-in user's own ("Mes tâches", the default) or
 * showing everyone's. The "Nouvelle tâche" button is the one of the top bar.
 */
export const TasksPage = () => {
  const translate = useTranslate();
  const [scope, setScope] = useState<Scope>("mine");
  return (
    <section>
      <h1 className="text-[22px] font-semibold">
        {translate("crm.shell.items.tasks")}
      </h1>
      <Tabs
        value={scope}
        onValueChange={(value) => setScope(value as Scope)}
        className="mt-2"
      >
        <TabsList aria-label={translate("resources.tasks.scope.label")}>
          <TabsTrigger value="mine">
            {translate("resources.tasks.scope.mine")}
          </TabsTrigger>
          <TabsTrigger value="all">
            {translate("resources.tasks.scope.all")}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="mt-4">
        <TasksListContent mine={scope === "mine"} />
      </div>
    </section>
  );
};
