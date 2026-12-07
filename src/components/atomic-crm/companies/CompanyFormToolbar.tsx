import { CancelButton } from "@/components/admin/cancel-button";
import { SaveButton } from "@/components/admin/form";

export const CompanyFormToolbar = ({ saveLabel }: { saveLabel?: string }) => (
  <div
    role="toolbar"
    className="sticky bottom-0 z-10 flex flex-row justify-end gap-2 rounded-2xl border border-border/60 bg-card/90 p-3 shadow-sm backdrop-blur"
  >
    <CancelButton />
    <SaveButton label={saveLabel} />
  </div>
);
