import {
  ListContextProvider,
  ResourceContextProvider,
  useList,
  useTranslate,
} from "ra-core";

import { IconAction } from "../misc/IconAction";
import { TasksIterator } from "./TasksIterator";

type TaskListProps = {
  tasks: any[];
  title: string;
  showContact?: boolean;
  isMobile: boolean;
};

export const TaskListFilter = ({
  tasks,
  title,
  showContact,
  isMobile,
}: TaskListProps) => {
  const translate = useTranslate();
  const listContext = useList({
    data: tasks,
    resource: "tasks",
    perPage: isMobile ? 10 : 5,
  });

  const { total } = listContext;

  if (!tasks?.length || !total) return null;

  return (
    <div
      data-slot="task-group"
      className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-xs"
    >
      <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="rounded-full bg-sub px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
          {total}
        </span>
      </div>
      <ResourceContextProvider value="tasks">
        <ListContextProvider value={listContext}>
          <TasksIterator showContact={showContact} />
        </ListContextProvider>
      </ResourceContextProvider>
      {total > listContext.perPage && (
        <div className="flex justify-center border-t border-border/60 py-1">
          <IconAction
            action="loadMore"
            variant="outline"
            label={translate("crm.common.load_more")}
            onClick={() => listContext.setPerPage(listContext.perPage + 10)}
          />
        </div>
      )}
    </div>
  );
};
