import { Droppable } from "@hello-pangea/dnd";
import { useTranslate } from "ra-core";
import { cn } from "@/lib/utils";

import { IconActionLink } from "../misc/IconAction";
import type { Deal, DealStage } from "../types";
import { DealCard } from "./DealCard";
import { formatDealAmount } from "./dealUtils";
import { useStageMailDrop } from "./useMailDeal";
import { useDealMoney } from "./useDealPipeline";

export const DealColumn = ({
  stage,
  deals,
  stages,
  onMove,
}: {
  stage: DealStage;
  deals: Deal[];
  stages: DealStage[];
  onMove: (deal: Deal, stage: string) => void;
}) => {
  const translate = useTranslate();
  const { currency, locale } = useDealMoney();
  const totalAmount = deals.reduce((sum, deal) => sum + (deal.amount ?? 0), 0);
  // A mail dropped on the column creates a deal at the top of this stage.
  const mailDrop = useStageMailDrop(stage.value, deals);
  return (
    <section aria-label={stage.label} className="min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-b border-border pb-1">
        <h2 className="min-w-0 flex-1 text-sm font-semibold break-words">
          {stage.label}
          <span className="sr-only">, </span>
          <span className="ml-2 font-normal text-muted-foreground">
            {deals.length}
          </span>
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {formatDealAmount(totalAmount, currency, locale)}
        </span>
        <IconActionLink
          action="add"
          to="/deals/create"
          state={{ record: { stage: stage.value } }}
          label={translate("crm.deals.add_to_stage", { stage: stage.label })}
          className="shrink-0"
        />
      </header>
      <Droppable droppableId={stage.value}>
        {(droppableProvided, snapshot) => (
          <div
            ref={droppableProvided.innerRef}
            {...droppableProvided.droppableProps}
            {...mailDrop}
            className={cn(
              "mt-2 flex min-h-24 flex-col rounded-md px-2 py-1 transition-colors motion-reduce:transition-none",
              snapshot.isDraggingOver ? "bg-accent" : "bg-muted",
              "data-[mail-over]:bg-accent",
            )}
          >
            {deals.map((deal, index) => (
              <DealCard
                key={deal.id}
                deal={deal}
                index={index}
                stages={stages}
                onMove={onMove}
              />
            ))}
            {droppableProvided.placeholder}
            {deals.length === 0 && !snapshot.isDraggingOver ? (
              <p className="py-3 text-center text-[13px] text-muted-foreground">
                {translate("crm.deals.column_empty")}
              </p>
            ) : null}
          </div>
        )}
      </Droppable>
    </section>
  );
};
