import { useState } from "react";
import { useTranslate } from "ra-core";

import { Chip, Chips } from "@/components/ui/segmented";
import { TasksListByDueDate } from "./TasksListByDueDate";

type Scope = "mine" | "all";

/**
 * The tasks grouped by due date. `mine` narrows them to the user's own.
 * `ownerChips` adds the "Mes tâches" / "Toutes les tâches" chips above the list
 * (default "Mes tâches") and then owns the choice, so `mine` is ignored.
 */
export const TasksListContent = ({
  mine = false,
  ownerChips = false,
}: {
  mine?: boolean;
  ownerChips?: boolean;
}) => {
  const translate = useTranslate();
  const [scope, setScope] = useState<Scope>("mine");
  return (
    <div className="flex flex-col gap-4">
      {ownerChips && (
        <Chips
          role="group"
          aria-label={translate("resources.tasks.scope.label")}
        >
          <Chip selected={scope === "mine"} onClick={() => setScope("mine")}>
            {translate("resources.tasks.scope.mine")}
          </Chip>
          <Chip selected={scope === "all"} onClick={() => setScope("all")}>
            {translate("resources.tasks.scope.all")}
          </Chip>
        </Chips>
      )}
      <TasksListByDueDate
        mine={ownerChips ? scope === "mine" : mine}
        emptyPlaceholder={
          <p className="text-sm text-muted-foreground">
            {translate("resources.tasks.empty_list_hint")}
          </p>
        }
      />
    </div>
  );
};
