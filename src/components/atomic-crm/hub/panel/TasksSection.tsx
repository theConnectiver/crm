import { ClipboardList } from "lucide-react";
import { useState } from "react";
import {
  useGetList,
  useLocaleState,
  useRecordContext,
  useTranslate,
  type Identifier,
} from "ra-core";

import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { IconAction } from "../../misc/IconAction";
import { ICON_DELETE, ICON_EDIT } from "./rowActionClasses";
import { formatRelativeDue } from "../../tasks/formatRelativeDue";
import { TaskCreateSheet } from "../../tasks/TaskCreateSheet";
import { TaskEditSheet } from "../../tasks/TaskEditSheet";
import { useTaskCheck } from "../../tasks/useTaskCheck";
import type { Contact, Task } from "../../types";
import { PanelEmpty, PanelSection, PanelSkeleton } from "./PanelSection";
import { useRecordDelete } from "./useRecordDelete";

/**
 * The tasks of the contact: open ones first by due date, done ones after with
 * a light strike. The checkbox checks in place and shows "Annuler"; delete
 * shows "Tâche supprimée" with "Annuler" and no dialog. The "+" icon opens the
 * task form.
 */
export const TasksSection = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<Identifier | null>(null);
  const { remove, isHidden } = useRecordDelete(
    "tasks",
    "crm.hub.panel.task_deleted",
  );
  const { data: tasks, isPending } = useGetList<Task>(
    "tasks",
    {
      pagination: { page: 1, perPage: 100 },
      sort: { field: "due_date", order: "ASC" },
      filter: { contact_id: record?.id },
    },
    { enabled: !!record },
  );
  if (!record) return null;
  if (isPending) return <PanelSkeleton />;
  const visible = (tasks ?? []).filter((task) => !isHidden(task.id));
  const ordered = [
    ...visible.filter((task) => !task.done_date),
    ...visible.filter((task) => task.done_date),
  ];
  return (
    <PanelSection
      title={translate("crm.hub.tabs.tasks")}
      action={
        <IconAction
          action="add"
          label={translate("crm.hub.panel.add_task")}
          onClick={() => setCreateOpen(true)}
        />
      }
    >
      <TaskCreateSheet
        open={createOpen}
        onOpenChange={setCreateOpen}
        contact_id={record.id}
      />
      {editId != null ? (
        <TaskEditSheet
          open
          onOpenChange={(open) => {
            if (!open) setEditId(null);
          }}
          taskId={editId}
        />
      ) : null}
      {ordered.length === 0 ? (
        <PanelEmpty
          icon={ClipboardList}
          text={translate("crm.hub.panel.tasks_empty")}
        />
      ) : (
        <ul className="flex flex-col">
          {ordered.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              onEdit={() => setEditId(task.id)}
              onDelete={() => remove(task)}
            />
          ))}
        </ul>
      )}
    </PanelSection>
  );
};

const TaskRow = ({
  task,
  onEdit,
  onDelete,
}: {
  task: Task;
  onEdit: () => void;
  onDelete: () => void;
}) => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { check, isPending } = useTaskCheck(task);
  const isDone = !!task.done_date;
  const due = formatRelativeDue(task.due_date, locale, translate);
  return (
    <li className="flex items-start">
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
          "min-w-0 flex-1 py-2.5 text-sm md:py-1.5",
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
        className={ICON_EDIT}
        label={translate("crm.hub.panel.edit_task")}
        onClick={onEdit}
      />
      <IconAction
        action="trash"
        className={ICON_DELETE}
        label={translate("crm.hub.panel.delete_task")}
        onClick={onDelete}
      />
    </li>
  );
};
