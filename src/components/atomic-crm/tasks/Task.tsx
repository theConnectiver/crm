import { useQueryClient } from "@tanstack/react-query";
import {
  useDeleteWithUndoController,
  useGetRecordRepresentation,
  useLocaleState,
  useNotify,
  useTranslate,
  useUpdate,
} from "ra-core";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ReferenceField } from "@/components/admin/reference-field";
import { IconMenuTrigger } from "../misc/IconAction";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { Avatar } from "../contacts/Avatar";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Contact, Task as TData } from "../types";
import { useTaskTypeLabel } from "./useTaskTypeLabel";
import { formatRelativeDue } from "./formatRelativeDue";
import { taskTypeIcon } from "./taskTypeIcons";
import { useTaskCheck } from "./useTaskCheck";
import { TaskEdit } from "./TaskEdit";
import { TaskEditSheet } from "./TaskEditSheet";
import { useIsMobile } from "@/hooks/use-mobile";

export const Task = ({
  task,
  showContact,
}: {
  task: TData;
  showContact?: boolean;
}) => {
  const isMobile = useIsMobile();
  const { taskTypes } = useConfigurationContext();
  const typeLabel = useTaskTypeLabel();
  const notify = useNotify();
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const queryClient = useQueryClient();
  const getContactRepresentation = useGetRecordRepresentation("contacts");
  const { check, isPending: isCheckPending } = useTaskCheck(task);

  const [openEdit, setOpenEdit] = useState(false);

  const handleCloseEdit = () => {
    setOpenEdit(false);
  };

  const [update, { isPending: isUpdatePending, isSuccess, variables }] =
    useUpdate();
  const { handleDelete } = useDeleteWithUndoController({
    record: task,
    redirect: false,
    mutationOptions: {
      onSuccess() {
        notify("resources.tasks.deleted", {
          undoable: true,
        });
      },
    },
  });

  const handleEdit = () => {
    setOpenEdit(true);
  };

  useEffect(() => {
    // We do not want to invalidate the query when a tack is checked or unchecked
    if (
      isUpdatePending ||
      !isSuccess ||
      variables?.data?.done_date != undefined
    ) {
      return;
    }

    queryClient.invalidateQueries({ queryKey: ["tasks", "getList"] });
  }, [queryClient, isUpdatePending, isSuccess, variables]);

  const labelId = `checkbox-list-label-${task.id}`;
  const isChecked = !!task.done_date;
  const due = formatRelativeDue(task.due_date, locale, translate);
  const hasType = !!task.type && task.type !== "none";
  const TypeIcon = hasType ? taskTypeIcon(task.type as string) : null;
  const typeName = hasType
    ? typeLabel(
        taskTypes.find((taskType) => taskType.value === task.type) ?? {
          value: task.type as string,
          label: task.type as string,
        },
      )
    : "";

  return (
    <>
      <div className="group flex items-start justify-between gap-1 px-3 transition-colors duration-150 hover:bg-sub motion-reduce:transition-none">
        <div className="flex flex-1 items-start gap-0">
          <label className="-my-1 flex size-11 shrink-0 items-center justify-center transition-transform duration-150 active:scale-90 motion-reduce:transition-none">
            <Checkbox
              id={labelId}
              checked={isChecked}
              onCheckedChange={check}
              disabled={isCheckPending}
              aria-label={translate(
                task.done_date
                  ? "resources.tasks.actions.mark_undone"
                  : "resources.tasks.actions.mark_done",
                { text: task.text },
              )}
            />
          </label>
          <div
            className={cn(
              "min-w-0 flex-1 pt-2 transition-opacity duration-300 motion-reduce:transition-none",
              isChecked && "opacity-60",
            )}
          >
            <div
              className={cn(
                "break-words text-sm font-medium transition-colors duration-300 motion-reduce:transition-none",
                isChecked && "text-muted-foreground line-through",
              )}
            >
              {task.text}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 pb-2.5 text-xs text-muted-foreground">
              {showContact && (
                <ReferenceField<TData, Contact>
                  source="contact_id"
                  reference="contacts"
                  record={task}
                  link={false}
                  className="inline-flex"
                  render={({ referenceRecord }) => {
                    if (!referenceRecord) return null;
                    return (
                      <Link
                        to={`/contacts/${referenceRecord.id}/show`}
                        aria-label={translate(
                          "resources.tasks.regarding_contact",
                          { name: getContactRepresentation(referenceRecord) },
                        )}
                        className="-my-2.5 -ml-2.5 inline-flex size-11 shrink-0 items-center justify-center rounded-full"
                      >
                        <Avatar
                          record={referenceRecord as Contact}
                          width={25}
                          height={25}
                        />
                      </Link>
                    );
                  }}
                />
              )}
              {due && (
                <span
                  className={cn(
                    "inline-flex items-center rounded-full bg-sub px-2 py-0.5 font-medium",
                    due.isOverdue &&
                      !isChecked &&
                      "bg-destructive/10 text-destructive",
                  )}
                >
                  {due.text}
                </span>
              )}
              {TypeIcon && (
                <span
                  role="img"
                  aria-label={typeName}
                  title={typeName}
                  className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand-strong"
                >
                  <TypeIcon aria-hidden="true" className="size-3.5" />
                  <span aria-hidden="true">{typeName}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="-mt-1 shrink-0">
          <DropdownMenu>
            <IconMenuTrigger
              action="more"
              label={translate("resources.tasks.actions.title")}
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                className="cursor-pointer h-12 md:h-8 px-4 md:px-2 text-base md:text-sm"
                onClick={() => {
                  update("tasks", {
                    id: task.id,
                    data: {
                      due_date: new Date(Date.now() + 24 * 60 * 60 * 1000)
                        .toISOString()
                        .slice(0, 10),
                    },
                    previousData: task,
                  });
                }}
              >
                {translate("resources.tasks.actions.postpone_tomorrow")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer h-12 md:h-8 px-4 md:px-2 text-base md:text-sm"
                onClick={() => {
                  update("tasks", {
                    id: task.id,
                    data: {
                      due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
                        .toISOString()
                        .slice(0, 10),
                    },
                    previousData: task,
                  });
                }}
              >
                {translate("resources.tasks.actions.postpone_next_week")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer h-12 md:h-8 px-4 md:px-2 text-base md:text-sm"
                onClick={handleEdit}
              >
                {translate("ra.action.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="cursor-pointer h-12 md:h-8 px-4 md:px-2 text-base md:text-sm"
                onClick={handleDelete}
              >
                {translate("ra.action.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {isMobile ? (
        <TaskEditSheet
          taskId={task.id}
          open={openEdit}
          onOpenChange={setOpenEdit}
        />
      ) : (
        <TaskEdit taskId={task.id} open={openEdit} close={handleCloseEdit} />
      )}
    </>
  );
};
