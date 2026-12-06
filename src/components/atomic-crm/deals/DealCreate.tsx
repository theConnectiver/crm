import { useQueryClient } from "@tanstack/react-query";
import {
  CreateBase,
  Form,
  useDataProvider,
  useListContext,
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
import { shiftDealIndexes } from "./dealIndex";
import { clearStageToShow, showStageOnBoard } from "./boardStage";

export const DealCreate = ({ open }: { open: boolean }) => {
  const redirect = useRedirect();
  const notify = useNotify();
  const dataProvider = useDataProvider();
  const { data: allDeals } = useListContext<Deal>();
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
    if (!allDeals) return;
    reindexStage(deal).catch(() =>
      notify("crm.deals.reindex_error", { type: "error" }),
    );
  };

  // increase the index of all deals in the same stage as the new deal
  const reindexStage = (deal: Deal) =>
    shiftDealIndexes(
      dataProvider,
      queryClient,
      (allDeals ?? []).filter(
        (d: Deal) => d.stage === deal.stage && d.id !== deal.id,
      ),
      1,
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
    <DialogTitle className="text-[22px] font-semibold">
      {translate("resources.deals.action.new")}
    </DialogTitle>
  );
};
