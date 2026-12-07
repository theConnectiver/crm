import { useDelete, useRecordContext, useTranslate } from "ra-core";
import { useNavigate } from "react-router";
import { EditButton } from "@/components/admin/edit-button";
import { IconAction } from "../misc/IconAction";
import { useUndoableDelete } from "../misc/undoableDelete";
import type { Company } from "../types";
import {
  markCompanyPending,
  unmarkCompanyPending,
} from "./pendingCompanyDeletes";

/**
 * Edit and delete the company of the surrounding record context. One place for
 * every width: the same two actions on the phone and on the desktop, with 44 px
 * touch targets below the md breakpoint. The deletion is undoable: the user
 * lands on the list at once, a toast "Entreprise <nom> supprimée" with Annuler
 * stays up, and the DELETE is sent when it expires.
 */
export const CompanyActions = ({ withEdit = true }: { withEdit?: boolean }) => {
  const translate = useTranslate();
  const record = useRecordContext<Company>();
  const navigate = useNavigate();
  const [deleteOne] = useDelete();
  // This page is left on purpose: its pending DELETE must wait for the toast.
  const { undoableDelete } = useUndoableDelete({ flushOnLeave: false });

  const onDelete = () => {
    if (!record) return;
    markCompanyPending(record.id);
    undoableDelete({
      id: record.id,
      message: translate("crm.companies.deleted", { name: record.name }),
      onUndo: () => unmarkCompanyPending(record.id),
      run: async () => {
        try {
          await deleteOne(
            "companies",
            { id: record.id, previousData: record },
            { returnPromise: true },
          );
        } catch (error) {
          // The company still exists: show it in the list again.
          unmarkCompanyPending(record.id);
          throw error;
        }
      },
    });
    navigate("/companies");
  };

  return (
    <div className="flex flex-wrap gap-2 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11 [&_[data-action]]:text-muted-foreground [&_[data-action=edit]]:hover:text-brand [&_[data-action=edit]]:focus-visible:text-brand [&_[data-action=trash]]:hover:text-destructive [&_[data-action=trash]]:focus-visible:text-destructive">
      {withEdit && (
        <EditButton label={translate("resources.companies.action.edit")} />
      )}
      <IconAction
        action="trash"
        tone="destructive"
        variant="outline"
        label={translate("ra.action.delete")}
        disabled={!record}
        onClick={onDelete}
      />
    </div>
  );
};
