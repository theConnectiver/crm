import { useTranslate } from "ra-core";
import { DeleteButton } from "@/components/admin/delete-button";
import { EditButton } from "@/components/admin/edit-button";

/**
 * Edit and delete the company of the surrounding record context. One place for
 * every width: the same two actions on the phone and on the desktop, with 44 px
 * touch targets below the md breakpoint. The deletion is undoable.
 */
export const CompanyActions = ({ withEdit = true }: { withEdit?: boolean }) => {
  const translate = useTranslate();
  return (
    <div className="flex flex-wrap gap-2 max-md:[&_a]:min-h-11 max-md:[&_button]:min-h-11">
      {withEdit && (
        <EditButton label={translate("resources.companies.action.edit")} />
      )}
      <DeleteButton />
    </div>
  );
};
