import { useTranslate } from "ra-core";
import { DrawerTitle } from "@/components/ui/drawer";
import { FormDrawer } from "../../misc/FormDrawer";
import { AppointmentEditor } from "./AppointmentEditor";
import type { DefaultRange } from "./appointmentForm";
import type { Appointment, AppointmentsApi } from "./appointmentsApi";

/**
 * "Nouvel événement": the appointment form in a form sheet (UI-05): a bottom
 * sheet on a phone, a bounded side sheet on desktop. The name and props stay
 * those of the former dialog so its callers do not change.
 */
export const NewEventDialog = ({
  accountId,
  open,
  onOpenChange,
  onSaved,
  api,
  dealId,
  defaultRange,
}: {
  accountId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (appointment: Appointment) => void;
  api?: AppointmentsApi;
  /** Pre-links the new event to this deal (the deal sheet). */
  dealId?: number;
  /** Opens the form on this range (dragged over the Agenda grid). */
  defaultRange?: DefaultRange;
}) => {
  const translate = useTranslate();
  return (
    <FormDrawer open={open} onOpenChange={onOpenChange}>
      <div className="box-content flex min-h-14 shrink-0 items-center border-b py-2 pr-13 pl-4">
        <DrawerTitle className="min-w-0 flex-1 text-lg leading-tight font-semibold break-words">
          {translate("crm.calendar.new_event")}
        </DrawerTitle>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <AppointmentEditor
          accountId={accountId}
          api={api}
          dealId={dealId}
          defaultRange={defaultRange}
          onSaved={(saved) => {
            onSaved(saved);
            onOpenChange(false);
          }}
        />
      </div>
    </FormDrawer>
  );
};
