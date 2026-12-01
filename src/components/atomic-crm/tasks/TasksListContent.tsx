import { TasksListByDueDate } from "./TasksListByDueDate";
import { useTranslate } from "ra-core";

/** The tasks grouped by due date; `mine` narrows them to the user's own. */
export const TasksListContent = ({ mine = false }: { mine?: boolean }) => {
  const translate = useTranslate();
  return (
    <div className="flex flex-col gap-4">
      <TasksListByDueDate
        mine={mine}
        emptyPlaceholder={
          <p className="text-sm text-muted-foreground">
            {translate("resources.tasks.empty_list_hint")}
          </p>
        }
      />
    </div>
  );
};
