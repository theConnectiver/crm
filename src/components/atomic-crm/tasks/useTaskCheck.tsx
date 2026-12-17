import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useTranslate, useUpdate } from "ra-core";
import { toast } from "sonner";

import { IconAction } from "../misc/IconAction";
import { UNDO_DELAY_MS } from "../misc/undoableDelete";
import type { Task } from "../types";

/**
 * Checks or unchecks a task. Checking it shows a toast with "Annuler" that
 * reopens the task. The toast is raised from the hook-level `onSuccess`, which
 * still runs when the row has already moved to "Terminées récemment" and
 * unmounted (a call-level callback would be dropped then).
 */
export const useTaskCheck = (task: Task) => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const translate = useTranslate();

  const reopen = async (previousData: Task) => {
    try {
      await dataProvider.update("tasks", {
        id: task.id,
        data: { done_date: null },
        previousData,
      });
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
    } catch {
      toast.error(translate("resources.tasks.undo_failed"));
    }
  };

  const [update, { isPending }] = useUpdate(undefined, undefined, {
    mutationMode: "optimistic",
    onError: () => {
      toast.error(translate("resources.tasks.update_failed"));
    },
    onSuccess: (_result, variables) => {
      const doneDate = variables.data?.done_date;
      if (!doneDate) return;
      const toastId = toast(translate("resources.tasks.done_toast"), {
        duration: UNDO_DELAY_MS,
        position: "bottom-center",
        // Never a dialog; kept above the home indicator on phones.
        className: "pb-[env(safe-area-inset-bottom)]",
        style: { marginBottom: "env(safe-area-inset-bottom)" },
        action: (
          <IconAction
            action="cancel"
            label={translate("crm.undo.action")}
            className="min-h-11 min-w-11"
            onClick={() => {
              toast.dismiss(toastId);
              void reopen({ ...task, done_date: doneDate });
            }}
          />
        ),
      });
    },
  });

  const check = () => {
    update("tasks", {
      id: task.id,
      data: { done_date: task.done_date ? null : new Date().toISOString() },
      previousData: task,
    });
  };

  return { check, isPending };
};
