import { CancelButton } from "@/components/admin/cancel-button";
import { SaveButton } from "@/components/admin/form";

// Sticky at the bottom of the scrolling dialog so Cancel and Save stay whole on
// screen; in the flow after the last field, so it covers nothing at the end.
export const DealFormToolbar = () => (
  <div
    role="toolbar"
    className="sticky bottom-0 z-10 -mx-6 flex flex-row justify-end gap-2 border-t border-border/60 bg-popover px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:[&_button]:h-[44px]"
  >
    <CancelButton />
    <SaveButton />
  </div>
);
