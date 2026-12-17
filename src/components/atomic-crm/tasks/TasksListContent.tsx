import { useState } from "react";
import { useTranslate } from "ra-core";
import { CheckCheck } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";
import { LoadingState } from "../misc/LoadingState";
import { TASK_LOADING_ROWS, TASK_ROW_HEIGHT } from "../misc/rowHeights";

import { Chip, Chips } from "@/components/ui/segmented";
import { TasksListByDueDate } from "./TasksListByDueDate";

const ACTIVE =
  "aria-pressed:bg-brand-soft aria-pressed:text-brand-strong aria-pressed:font-medium";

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
          <Chip
            className={ACTIVE}
            selected={scope === "mine"}
            onClick={() => setScope("mine")}
          >
            {translate("resources.tasks.scope.mine")}
          </Chip>
          <Chip
            className={ACTIVE}
            selected={scope === "all"}
            onClick={() => setScope("all")}
          >
            {translate("resources.tasks.scope.all")}
          </Chip>
        </Chips>
      )}
      <TasksListByDueDate
        mine={ownerChips ? scope === "mine" : mine}
        pendingPlaceholder={
          <LoadingState rows={TASK_LOADING_ROWS} rowHeight={TASK_ROW_HEIGHT} />
        }
        emptyPlaceholder={
          <div className="rounded-2xl border border-border/60 bg-card shadow-xs">
            <EmptyState
              icon={CheckCheck}
              title={translate("resources.tasks.empty_list_hint")}
            />
          </div>
        }
      />
    </div>
  );
};
