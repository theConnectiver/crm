import {
  EditBase,
  Form,
  useEditContext,
  useNotify,
  useRecordContext,
  useRedirect,
  useTranslate,
} from "ra-core";
import { DeleteButton } from "@/components/admin/delete-button";
import { IconActionLink } from "../misc/IconAction";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import type { Deal } from "../types";
import { DealFormToolbar } from "./DealFormToolbar";
import { DealInputs } from "./DealInputs";
import { useDealStages } from "./useDealPipeline";
import { dealDialogClass, useNeutralDialogFocus } from "./dealDialog";
import { toISODateOnly } from "./dealUtils";

// A closing date stored as a full date-time is saved back as its plain day.
const keepClosingDay = (data: Deal): Deal => ({
  ...data,
  expected_closing_date:
    toISODateOnly(data.expected_closing_date) ?? data.expected_closing_date,
});

export const DealEdit = ({ open, id }: { open: boolean; id?: string }) => {
  const redirect = useRedirect();
  const notify = useNotify();
  const { isPending } = useDealStages();
  const { ref, initialFocus } = useNeutralDialogFocus();

  const handleClose = () => {
    redirect("/deals", undefined, undefined, undefined, {
      _scrollToTop: false,
    });
  };

  return (
    <Dialog open={open} onOpenChange={() => handleClose()}>
      <DialogContent
        ref={ref}
        initialFocus={initialFocus}
        className={dealDialogClass}
      >
        {id && !isPending ? (
          <EditBase
            id={id}
            mutationMode="pessimistic"
            transform={keepClosingDay}
            mutationOptions={{
              onSuccess: () => {
                notify("resources.deals.updated", {});
                redirect(`/deals/${id}/show`, undefined, undefined, undefined, {
                  _scrollToTop: false,
                });
              },
            }}
          >
            <EditHeader />
            <Form warnWhenUnsavedChanges>
              <div className="flex flex-col gap-5">
                <DealInputs />
                <DealFormToolbar />
              </div>
            </Form>
          </EditBase>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

function EditHeader() {
  const translate = useTranslate();
  const { defaultTitle } = useEditContext<Deal>();
  const deal = useRecordContext<Deal>();
  if (!deal) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pr-14">
      <DialogTitle className="text-[22px] leading-7 font-semibold tracking-tight">
        {defaultTitle}
      </DialogTitle>
      <div className="flex gap-2 max-md:[&_button]:min-h-[44px]">
        <IconActionLink
          action="backToRecord"
          variant="outline"
          to={`/deals/${deal.id}/show`}
          label={translate("resources.deals.action.back_to_deal")}
          className="max-md:size-11"
        />
        <DeleteButton />
      </div>
    </div>
  );
}
