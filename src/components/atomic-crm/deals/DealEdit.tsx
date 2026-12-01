import {
  EditBase,
  Form,
  useEditContext,
  useNotify,
  useRecordContext,
  useRedirect,
  useTranslate,
} from "ra-core";
import { Link } from "react-router";
import { DeleteButton } from "@/components/admin/delete-button";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import type { Deal } from "../types";
import { DealFormToolbar } from "./DealFormToolbar";
import { DealInputs } from "./DealInputs";
import { useDealStages } from "./useDealPipeline";
import { dealDialogClass } from "./dealDialog";

export const DealEdit = ({ open, id }: { open: boolean; id?: string }) => {
  const redirect = useRedirect();
  const notify = useNotify();
  const { isPending } = useDealStages();

  const handleClose = () => {
    redirect("/deals", undefined, undefined, undefined, {
      _scrollToTop: false,
    });
  };

  return (
    <Dialog open={open} onOpenChange={() => handleClose()}>
      <DialogContent className={dealDialogClass}>
        {id && !isPending ? (
          <EditBase
            id={id}
            mutationMode="pessimistic"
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
            <Form>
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
    <div className="flex flex-wrap items-center justify-between gap-2 pr-10">
      <DialogTitle className="text-[22px] font-semibold">
        {defaultTitle}
      </DialogTitle>
      <div className="flex gap-2 max-md:[&_button]:min-h-[44px]">
        <DeleteButton />
        <Link
          to={`/deals/${deal.id}/show`}
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-[44px] md:h-10",
          )}
        >
          {translate("resources.deals.action.back_to_deal")}
        </Link>
      </div>
    </div>
  );
}
