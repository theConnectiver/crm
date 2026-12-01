import { CancelButton } from "@/components/admin/cancel-button";
import { SaveButton } from "@/components/admin/form";

export const DealFormToolbar = () => (
  <div
    role="toolbar"
    className="flex flex-row justify-end gap-2 border-t border-border pt-5 max-md:[&_button]:h-[44px]"
  >
    <CancelButton />
    <SaveButton />
  </div>
);
