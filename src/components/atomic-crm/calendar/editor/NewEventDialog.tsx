import { useTranslate } from "ra-core";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AppointmentEditor } from "./AppointmentEditor";
import type { Appointment, AppointmentsApi } from "./appointmentsApi";

/** "Nouvel événement": the appointment form in a dialog (full screen on a phone). */
export const NewEventDialog = ({
  accountId,
  open,
  onOpenChange,
  onSaved,
  api,
  dealId,
}: {
  accountId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (appointment: Appointment) => void;
  api?: AppointmentsApi;
  /** Pre-links the new event to this deal (the deal sheet). */
  dealId?: number;
}) => {
  const translate = useTranslate();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* content-start: on a phone the dialog is as tall as the screen, and a grid
          would otherwise spread its rows apart */}
      <DialogContent className="content-start">
        <DialogHeader>
          <DialogTitle>{translate("crm.calendar.new_event")}</DialogTitle>
        </DialogHeader>
        <AppointmentEditor
          accountId={accountId}
          api={api}
          dealId={dealId}
          onSaved={(saved) => {
            onSaved(saved);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};
