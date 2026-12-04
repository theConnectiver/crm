import { useState } from "react";
import { useRecordContext, useTranslate } from "ra-core";
import { Skeleton } from "@/components/ui/skeleton";
import { IconAction } from "../misc/IconAction";

import { TasksListByDueDate } from "../tasks/TasksListByDueDate";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import type { Contact } from "../types";

/** `withAdd=false` when the page already carries the add-task icon (the hub header). */
export const ContactTasksList = ({ withAdd = true }: { withAdd?: boolean }) => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);

  if (!record) return null;

  return (
    <>
      {withAdd ? (
        <>
          <TaskCreateSheet
            open={taskCreateOpen}
            onOpenChange={setTaskCreateOpen}
            contact_id={record.id}
          />
          <IconAction
            action="newTask"
            variant="outline"
            className="mb-4"
            label={translate("resources.tasks.action.add")}
            onClick={() => setTaskCreateOpen(true)}
          />
        </>
      ) : null}
      <TasksListByDueDate
        filterByContact={record.id}
        emptyPlaceholder={
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <p className="text-muted-foreground">
              {translate("resources.tasks.empty")}
            </p>
          </div>
        }
        pendingPlaceholder={
          <div className="flex flex-col gap-4">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton className="w-full h-10" key={index} />
            ))}
          </div>
        }
      />
    </>
  );
};
