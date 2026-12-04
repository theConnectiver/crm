import { CancelButton } from "@/components/admin/cancel-button";
import { SaveButton } from "@/components/admin/form";

export const FormToolbar = () => (
  <div
    role="toolbar"
    className="sticky bottom-[var(--tab-bar-height,0px)] mt-4 flex flex-row justify-end gap-2 border-t bg-card pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3 [&_button]:min-h-11 md:[&_button]:min-h-9"
  >
    <CancelButton />
    <SaveButton />
  </div>
);
