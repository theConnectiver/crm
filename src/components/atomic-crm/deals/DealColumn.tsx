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
  const mailDrop = useStageMailDrop(stage.value);
  return (
    <section
      aria-label={stage.label}
      className="min-w-0 rounded-2xl border border-border/60 bg-card p-3 shadow-xs"
    >
      <header className="flex items-start justify-between gap-2 pb-1">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="min-w-0 text-sm font-semibold tracking-tight [overflow-wrap:normal]">
            {stage.label}
            <span className="sr-only">, </span>
            <span className="mt-1 flex w-fit min-w-6 justify-center rounded-full bg-brand-soft px-1.5 text-xs font-medium text-brand-strong tabular-nums">
              {deals.length}
            </span>
          </h2>
          <p className="text-xs font-medium text-muted-foreground tabular-nums">
            {formatDealAmount(totalAmount, currency, locale)}
          </p>
        </div>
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
              "mt-2 flex min-h-24 flex-col rounded-xl transition-colors motion-reduce:transition-none",
              snapshot.isDraggingOver ? "bg-brand-soft" : "bg-muted/50",
              "data-[mail-over]:bg-brand-soft",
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
              <p className="rounded-xl border border-dashed border-border py-6 text-center text-[13px] text-muted-foreground">
                {translate("crm.deals.column_empty")}
              </p>
            ) : null}
          </div>
        )}
      </Droppable>
    </section>
  );
};
