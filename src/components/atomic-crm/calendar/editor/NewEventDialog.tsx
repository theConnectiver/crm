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
}: {
  accountId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (appointment: Appointment) => void;
  api?: AppointmentsApi;
}) => {
  const translate = useTranslate();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{translate("crm.calendar.new_event")}</DialogTitle>
        </DialogHeader>
        <AppointmentEditor
          accountId={accountId}
          api={api}
          onSaved={(saved) => {
            onSaved(saved);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
};
