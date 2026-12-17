import {
  useGetIdentity,
  useGetList,
  useLocaleState,
  useTranslate,
} from "ra-core";
import { useEffect, useState } from "react";
import { IconAction } from "../misc/IconAction";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

import type { Deal } from "../types";
import { DealCardContent } from "./DealCard";
import { getRelativeTimeString } from "./dealUtils";
import { dealDialogClass } from "./dealDialog";

export const DealArchivedList = () => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { identity } = useGetIdentity();
  const {
    data: archivedLists,
    total,
    isPending,
  } = useGetList("deals", {
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "archived_at", order: "DESC" },
    // `notnull` is the records API spelling of "is not null".
    filter: { "archived_at@is": "notnull" },
  });
  const [openDialog, setOpenDialog] = useState(false);

  useEffect(() => {
    if (!isPending && total === 0) {
      setOpenDialog(false);
    }
  }, [isPending, total]);

  useEffect(() => {
    setOpenDialog(false);
  }, [archivedLists]);

  if (!identity || isPending || !total || !archivedLists) return null;

  // Group archived lists by date
  const archivedListsByDate: { [date: string]: Deal[] } = archivedLists.reduce(
    (acc, deal) => {
      const date = new Date(deal.archived_at).toDateString();
      if (!acc[date]) {
        acc[date] = [];
      }
      acc[date].push(deal);
      return acc;
    },
    {} as { [date: string]: Deal[] },
  );

  return (
    <div className="w-full flex flex-row items-center justify-center">
      <IconAction
        action="viewArchived"
        variant="outline"
        className="my-4"
        label={translate("resources.deals.archived.view")}
        onClick={() => setOpenDialog(true)}
      />
      <Dialog open={openDialog} onOpenChange={() => setOpenDialog(false)}>
        <DialogContent className={dealDialogClass}>
          <DialogTitle className="text-[22px] font-semibold">
            {translate("resources.deals.archived.list_title")}
          </DialogTitle>
          {archivedLists.length < total && (
            <p role="status" className="text-xs text-muted-foreground">
              {translate("crm.common.showing_of", {
                shown: archivedLists.length,
                total,
              })}
            </p>
          )}
          <div className="flex flex-col gap-6">
            {Object.entries(archivedListsByDate).map(([date, deals]) => (
              <section key={date} className="flex flex-col">
                <h3 className="text-xs font-semibold text-muted-foreground">
                  {getRelativeTimeString(date, locale)}
                </h3>
                {deals.map((deal: Deal) => (
                  <DealCardContent key={deal.id} deal={deal} />
                ))}
              </section>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
