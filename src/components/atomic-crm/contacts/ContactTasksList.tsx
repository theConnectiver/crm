import { useState } from "react";
import { useRecordContext, useTranslate } from "ra-core";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";

import { TasksListByDueDate } from "../tasks/TasksListByDueDate";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";
import type { Contact } from "../types";

export const ContactTasksList = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);

  if (!record) return null;

  return (
    <>
      <TaskCreateSheet
        open={taskCreateOpen}
        onOpenChange={setTaskCreateOpen}
        contact_id={record.id}
      />
      <Button
        variant="outline"
        className="mb-4 h-11 w-full"
        onClick={() => setTaskCreateOpen(true)}
      >
        {translate("resources.tasks.action.add")}
      </Button>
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
