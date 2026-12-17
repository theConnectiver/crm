import { useQueryClient } from "@tanstack/react-query";
import {
  CreateBase,
  Form,
  useDataProvider,
  useNotify,
  useRedirect,
  useTranslate,
} from "ra-core";
import { useLocation } from "react-router";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import type { Deal } from "../types";
import { DealFormToolbar } from "./DealFormToolbar";
import { DealInputs } from "./DealInputs";
import { useDealStages } from "./useDealPipeline";
import { dealDialogClass } from "./dealDialog";
import { compactStageIndexes, enqueueStageTask } from "./dealIndex";
import { clearStageToShow, showStageOnBoard } from "./boardStage";

export const DealCreate = ({ open }: { open: boolean }) => {
  const redirect = useRedirect();
  const notify = useNotify();
  const dataProvider = useDataProvider();
  const { stages, isPending } = useDealStages();
  // The contact hub links here with the contact already chosen.
  const state = useLocation().state as { contact_id?: number } | null;
  const contactIds = state?.contact_id != null ? [state.contact_id] : [];

  const handleClose = () => {
    // Closed without a saved deal: no board should jump to a stale stage.
    clearStageToShow();
    redirect("/deals");
  };

  const queryClient = useQueryClient();

  // The dialog closes first, the moment the deal is saved. The reindexing of the
  // stage runs after, in the background, and never navigates: a redirect that
  // came last used to close a record the user had opened in the meantime.
  const onSuccess = (deal: Deal) => {
    showStageOnBoard(deal.stage);
    redirect("/deals");
    reindexStage(deal).catch(() =>
      notify("crm.deals.reindex_error", { type: "error" }),
    );
  };

  // Puts the new deal first and makes the stage dense again. The stage is read
  // inside the queued task (never from the cached list), after every earlier
  // drag, drop or undo of the same stage has finished.
  const reindexStage = (deal: Deal) =>
    enqueueStageTask(deal.stage, () =>
      compactStageIndexes(dataProvider, queryClient, deal.stage, deal.id),
    );

  return (
    <Dialog open={open} onOpenChange={() => handleClose()}>
      <DialogContent className={dealDialogClass}>
        {isPending ? null : (
          <CreateBase resource="deals" mutationOptions={{ onSuccess }}>
            <CreateHeader />
            {/* The owner comes from the owner field; a deal never carries the
                session e-mail as `sales_id`. */}
            <Form
              warnWhenUnsavedChanges
              defaultValues={{
                contact_ids: contactIds,
                index: 0,
                stage: stages[0]?.value,
                amount: 0,
              }}
            >
              <div className="flex flex-col gap-5">
                <DealInputs />
                <DealFormToolbar />
              </div>
            </Form>
          </CreateBase>
        )}
      </DialogContent>
    </Dialog>
  );
};

const CreateHeader = () => {
  const translate = useTranslate();
  return (
    <DialogTitle className="text-[22px] leading-7 font-semibold tracking-tight">
      {translate("resources.deals.action.new")}
    </DialogTitle>
  );
};
