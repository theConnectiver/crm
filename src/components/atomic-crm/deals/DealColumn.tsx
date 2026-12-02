import { Droppable } from "@hello-pangea/dnd";
import { useTranslate } from "ra-core";

import type { Deal, DealStage } from "../types";
import { DealCard } from "./DealCard";
import { formatDealAmount } from "./dealUtils";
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
  return (
    <section aria-label={stage.label} className="min-w-0">
      <header className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 border-b border-border pb-2">
        <h2 className="min-w-0 text-sm font-semibold break-words">
          {stage.label}
          <span className="sr-only">, </span>
          <span className="ml-2 font-normal text-muted-foreground">
            {deals.length}
          </span>
        </h2>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {formatDealAmount(totalAmount, currency, locale)}
        </span>
      </header>
      <Droppable droppableId={stage.value}>
        {(droppableProvided, snapshot) => (
          <div
            ref={droppableProvided.innerRef}
            {...droppableProvided.droppableProps}
            className={`flex min-h-16 flex-col ${
              snapshot.isDraggingOver ? "bg-muted" : ""
            }`}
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
