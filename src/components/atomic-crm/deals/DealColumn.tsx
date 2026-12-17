import { Droppable } from "@hello-pangea/dnd";
import { useTranslate } from "ra-core";
import { useEffect, useRef } from "react";
import { Skeleton } from "@/components/ui/skeleton";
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
  total,
  isPending,
  hasMore,
  isLoadingMore,
  stages,
  onMove,
  onLoadMore,
}: {
  stage: DealStage;
  // The cards loaded so far, in board order.
  deals: Deal[];
  // Every non-archived deal of the stage.
  total: number;
  isPending: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  stages: DealStage[];
  onMove: (deal: Deal, stage: string) => void;
  onLoadMore: () => void;
}) => {
  const translate = useTranslate();
  const { currency, locale } = useDealMoney();
  const totalAmount = deals.reduce((sum, deal) => sum + (deal.amount ?? 0), 0);
  // A mail dropped on the column creates a deal at the top of this stage.
  const mailDrop = useStageMailDrop(stage.value);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Read through a ref so the observer is not rebuilt on each render.
  const onLoadMoreRef = useRef(onLoadMore);
  useEffect(() => {
    onLoadMoreRef.current = onLoadMore;
  });

  // The sentinel sits under the last card: when it scrolls into view, the next
  // page loads. Rebuilt when the cards change, so a short column that still
  // shows the sentinel after a page keeps loading.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || isLoadingMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting))
        onLoadMoreRef.current();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, deals.length]);

  return (
    <section aria-label={stage.label} className="min-w-0">
      <header className="grid min-h-[4.25rem] grid-cols-[minmax(0,1fr)_auto] content-start gap-x-2 gap-y-1 px-1 pb-2">
        <h2 className="col-start-1 row-start-1 min-w-0 self-center text-sm font-semibold tracking-tight [overflow-wrap:normal]">
          {stage.label}
          <span className="sr-only">, {total}</span>
        </h2>
        <p className="col-start-1 row-start-2 flex items-center gap-2 text-xs font-medium text-muted-foreground tabular-nums">
          <span
            aria-hidden="true"
            className="inline-flex min-w-6 justify-center rounded-full bg-brand-soft px-1.5 text-brand-strong"
          >
            {total}
          </span>
          {/* The amount sums the loaded cards only: shown once they are all loaded, so it never reads as the total of the count. */}
          {hasMore ? null : (
            <span>{formatDealAmount(totalAmount, currency, locale)}</span>
          )}
        </p>
        <IconActionLink
          action="add"
          to="/deals/create"
          state={{ record: { stage: stage.value } }}
          label={translate("crm.deals.add_to_stage", { stage: stage.label })}
          className="col-start-2 row-span-2 row-start-1 shrink-0"
        />
      </header>
      <Droppable droppableId={stage.value}>
        {(droppableProvided, snapshot) => (
          <div
            ref={droppableProvided.innerRef}
            {...droppableProvided.droppableProps}
            {...mailDrop}
            className={cn(
              "mt-1 flex min-h-24 flex-col gap-2 rounded-xl p-1 transition-colors motion-reduce:transition-none",
              snapshot.isDraggingOver ? "bg-brand-soft" : "bg-muted/60",
              "data-[mail-over]:bg-brand-soft",
            )}
          >
            {isPending ? (
              <>
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </>
            ) : null}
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
            {hasMore ? (
              <div
                ref={sentinelRef}
                data-slot="deal-column-sentinel"
                aria-hidden="true"
                className="flex h-16 items-stretch"
              >
                {isLoadingMore ? <Skeleton className="h-full w-full" /> : null}
              </div>
            ) : null}
            {!isPending && total === 0 && !snapshot.isDraggingOver ? (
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
