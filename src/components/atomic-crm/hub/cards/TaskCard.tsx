import { useLocaleState, useRecordContext, useTranslate } from "ra-core";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { IconAction } from "../../misc/IconAction";
import { formatRelativeDue } from "../../tasks/formatRelativeDue";
import { TaskEditSheet } from "../../tasks/TaskEditSheet";
import { useTaskCheck } from "../../tasks/useTaskCheck";
import type { Contact, Task } from "../../types";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { RecordCard } from "./RecordCard";
import { asText, useLiveRecord } from "./recordFields";

/**
 * A task of the contact as a card: the checkbox checks it in place and shows
 * « Annuler » (same hook as the side panel), the pencil opens the task form.
 * Done tasks show a light strike. Only the task items of the timeline reach it.
 */
export const TaskCard = ({ item }: CardProps) =>
  item.kind === "task" ? <TaskCardView item={item} /> : null;

const TaskCardView = ({ item }: { item: OtherItem }) => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const contact = useRecordContext<Contact>();
  const [editOpen, setEditOpen] = useState(false);
  const { record, gone } = useLiveRecord<Task>("tasks", item.id);
  const task: Task = record ?? {
    id: item.id,
    contact_id: contact?.id ?? 0,
    type: asText(item.type) ?? "none",
    text: asText(item.text) ?? "",
    due_date: asText(item.dueDate) ?? "",
    done_date: asText(item.doneDate),
  };
  const { check, isPending } = useTaskCheck(task);
  if (gone) return null;
  const isDone = !!task.done_date;
  const due = formatRelativeDue(task.due_date, locale, translate);
  return (
    <RecordCard
      label={translate("crm.hub.cards.task_label", { text: task.text })}
    >
      <label className="-ml-3 flex size-11 shrink-0 items-center justify-center md:size-8">
        <Checkbox
          checked={isDone}
          onCheckedChange={check}
          disabled={isPending}
          aria-label={translate(
            isDone
              ? "resources.tasks.actions.mark_undone"
              : "resources.tasks.actions.mark_done",
            { text: task.text },
          )}
        />
      </label>
      <div
        className={cn(
          "min-w-0 flex-1 py-2.5 md:py-1.5",
          isDone && "opacity-60",
        )}
      >
        <div
          className={cn(
            "break-words font-medium",
            isDone && "text-muted-foreground line-through",
          )}
        >
          {task.text}
        </div>
        {due ? (
          <div
            className={cn(
              "text-muted-foreground",
              due.isOverdue && !isDone && "font-medium text-destructive",
            )}
          >
            {due.text}
          </div>
        ) : null}
      </div>
      <IconAction
        action="edit"
        label={translate("crm.hub.panel.edit_task")}
        onClick={() => setEditOpen(true)}
      />
      {editOpen ? (
        <TaskEditSheet
          open
          onOpenChange={(open) => {
            if (!open) setEditOpen(false);
          }}
          taskId={task.id}
        />
      ) : null}
    </RecordCard>
  );
};
