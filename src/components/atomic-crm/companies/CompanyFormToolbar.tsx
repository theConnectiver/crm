import { CancelButton } from "@/components/admin/cancel-button";
import { SaveButton } from "@/components/admin/form";

export const CompanyFormToolbar = ({ saveLabel }: { saveLabel?: string }) => (
  <div
    role="toolbar"
    className="flex flex-row justify-end gap-2 border-t border-border pt-5"
  >
    <CancelButton />
    <SaveButton label={saveLabel} />
  </div>
);
