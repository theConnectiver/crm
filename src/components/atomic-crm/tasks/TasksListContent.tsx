import { useState } from "react";
import { useTranslate } from "ra-core";
import { CheckCheck } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "../misc/EmptyState";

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
          <div
            role="status"
            aria-busy="true"
            data-slot="tasks-skeleton"
            className="overflow-hidden rounded-2xl border border-border/60 bg-card p-4 shadow-xs"
          >
            <span className="sr-only">{translate("crm.errors.loading")}</span>
            <Skeleton className="mb-4 h-4 w-24" />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3 py-3">
                <Skeleton className="size-5 rounded-md" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </div>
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
