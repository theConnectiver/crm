import {
  DragDropContext,
  type DragStart,
  type DragUpdate,
  type DropResult,
  type ResponderProvided,
} from "@hello-pangea/dnd";
import { useQueryClient } from "@tanstack/react-query";
import isEqual from "lodash/isEqual";
import { useDataProvider, useNotify, useTranslate } from "ra-core";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useIsMobile } from "@/hooks/use-mobile";

import { IconAction } from "../misc/IconAction";
import { UNDO_DELAY_MS } from "../misc/undoableDelete";
import type { Deal } from "../types";
import { peekStageToShow, takeStageToShow } from "./boardStage";
import { moveDeal } from "./dealIndex";
import { DealColumn } from "./DealColumn";
import type { DealsByStage } from "./stages";
import { getDealsByStage } from "./stages";
import { useDealStages } from "./useDealPipeline";
import { useDealColumns } from "./useDealColumns";

// The page CSP lets a <style> run only with the nonce of the response; the
// drag-and-drop library injects its own <style> elements and takes it here.
const cspNonce = () =>
  document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce || undefined;

export const DealListContent = () => {
  const { stages: dealStages, isPending: stagesPending } = useDealStages();
  const {
    columns,
    loadedDeals: unorderedDeals,
    loadMore,
    readWholeStage,
  } = useDealColumns(dealStages);
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  // The stage shown on a phone; null until a tab is pressed (first stage then).
  const [activeStage, setActiveStage] = useState<string | null>(
    peekStageToShow,
  );

  const [dealsByStage, setDealsByStage] = useState<DealsByStage>(
    getDealsByStage([], dealStages),
  );

  // The board stays mounted under the creation dialog: take the stage of the
  // deal just created once the list holds it.
  useEffect(() => {
    const stage = takeStageToShow();
    if (stage) setActiveStage(stage);
  }, [unorderedDeals]);

  useEffect(() => {
    if (unorderedDeals) {
      const newDealsByStage = getDealsByStage(unorderedDeals, dealStages);
      if (!isEqual(newDealsByStage, dealsByStage)) {
        setDealsByStage(newDealsByStage);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unorderedDeals, dealStages]);

  if (stagesPending) return null;

  const refetchColumns = () =>
    queryClient.invalidateQueries({ queryKey: ["deals", "getList"] });

  // The card a deal lands in front of at `position` of `stage` (undefined: the
  // end). Past the cards loaded so far, the stage is read whole from the server.
  const beforeIdAt = async (stage: string, position: number) => {
    const column = dealsByStage[stage] ?? [];
    const loaded = columns[stage];
    if (position < column.length || !loaded?.hasMore)
      return column[position]?.id;
    const whole = await readWholeStage(stage);
    return whole[position]?.id;
  };

  const move = async (
    source: { droppableId: string; index: number },
    destination: { droppableId: string; index: number },
  ): Promise<boolean> => {
    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) {
      return false;
    }

    const sourceStage = source.droppableId;
    const destinationStage = destination.droppableId;
    const sourceDeal = dealsByStage[sourceStage][source.index]!;
    // Moving down inside a column, the destination index is the final position,
    // so the card goes after the one that holds that position now.
    const beforeId = await beforeIdAt(
      destinationStage,
      destinationStage === sourceStage && destination.index > source.index
        ? destination.index + 1
        : destination.index,
    );

    // compute local state change synchronously
    setDealsByStage(
      updateDealStageLocal(
        sourceDeal,
        { stage: sourceStage, index: source.index },
        { stage: destinationStage, index: destination.index },
        dealsByStage,
      ),
    );

    // persist the changes
    return moveDeal(dataProvider, queryClient, {
      dealId: sourceDeal.id,
      fromStage: sourceStage,
      toStage: destinationStage,
      beforeId,
    })
      .then(() => true)
      .catch(() => {
        notify(translate("crm.deals.move_error"), { type: "error" });
        return false;
      })
      .then((saved) => {
        void refetchColumns();
        return saved;
      });
  };

  // Screen reader announcements of the drag, in French, with the deal and stage
  // names instead of the library's English text and raw identifiers.
  const announceFor = (
    key: string,
    source: { droppableId: string; index: number },
    destination: { droppableId: string; index: number } | null | undefined,
    provided: ResponderProvided,
  ) => {
    const deal = dealsByStage[source.droppableId]?.[source.index];
    const target = destination ?? source;
    const stage = dealStages.find((s) => s.value === target.droppableId);
    if (!deal) return;
    provided.announce(
      translate(key, {
        name: deal.name,
        stage: stage?.label ?? target.droppableId,
        position: target.index + 1,
      }),
    );
  };

  const onDragStart = ({ source }: DragStart, provided: ResponderProvided) =>
    announceFor("crm.deals.announce.start", source, source, provided);

  const onDragUpdate = (
    { source, destination }: DragUpdate,
    provided: ResponderProvided,
  ) =>
    announceFor(
      destination
        ? "crm.deals.announce.update"
        : "crm.deals.announce.update_none",
      source,
      destination,
      provided,
    );

  const onDragEnd = (
    { destination, source, reason }: DropResult,
    provided: ResponderProvided,
  ) => {
    if (reason === "CANCEL" || !destination) {
      announceFor("crm.deals.announce.cancel", source, source, provided);
      return;
    }
    announceFor("crm.deals.announce.drop", source, destination, provided);
    void move(source, destination);
  };

  // Puts a deal back where it was: its former stage, in front of the card that
  // followed it (the end when that card is gone). Positions are read inside the
  // queued task, so the undo is right whatever moved meanwhile.
  const undoMove = async (
    deal: Deal,
    fromStage: string,
    toStage: string,
    beforeId: Deal["id"] | undefined,
  ) => {
    try {
      await moveDeal(dataProvider, queryClient, {
        dealId: deal.id,
        fromStage: toStage,
        toStage: fromStage,
        beforeId,
      });
    } catch {
      notify(translate("crm.deals.move_error"), { type: "error" });
    }
    void refetchColumns();
  };

  // The finger-friendly way to move a deal: the stage menu icon of its row.
  // The deal goes to the end of the chosen stage; a toast with "Annuler" says
  // where it went and puts it back (never a dialog).
  const moveToStage = (deal: Deal, stage: string) => {
    const source = Object.entries(dealsByStage).find(([, deals]) =>
      deals.some((d) => d.id === deal.id),
    );
    if (!source || source[0] === stage) return;
    const fromStage = source[0];
    const fromIndex = source[1].findIndex((d) => d.id === deal.id);
    // The card that follows it now: the undo puts the deal back in front of it.
    // Read before move() splices the column in place.
    const followingId = source[1][fromIndex + 1]?.id;
    void move(
      { droppableId: fromStage, index: fromIndex },
      // Past the last card of the stage: the end of it, loaded or not.
      { droppableId: stage, index: columns[stage]?.total ?? 0 },
    ).then((saved) => {
      if (!saved) return;
      setActiveStage(stage);
      const toastId = toast(
        translate("crm.deals.moved_toast", {
          name: deal.name,
          stage: dealStages.find((s) => s.value === stage)?.label ?? stage,
        }),
        {
          duration: UNDO_DELAY_MS,
          position: "bottom-center",
          // Kept above the home indicator on phones.
          className: "pb-[env(safe-area-inset-bottom)]",
          style: { marginBottom: "env(safe-area-inset-bottom)" },
          action: (
            <IconAction
              action="cancel"
              label={translate("crm.undo.action")}
              className="min-h-11 min-w-11"
              onClick={() => {
                toast.dismiss(toastId);
                setActiveStage(fromStage);
                void undoMove(deal, fromStage, stage, followingId);
              }}
            />
          ),
        },
      );
    });
  };

  // Phone: one stage at a time. The tab shown is the chosen one, else the first.
  const activeStageDef =
    dealStages.find((s) => s.value === activeStage) ?? dealStages[0];

  return (
    <DragDropContext
      onDragStart={onDragStart}
      onDragUpdate={onDragUpdate}
      onDragEnd={onDragEnd}
      nonce={cspNonce()}
      dragHandleUsageInstructions={translate("crm.deals.drag_instructions")}
    >
      {isMobile && activeStageDef ? (
        <Tabs
          value={activeStageDef.value}
          onValueChange={(value) => setActiveStage(String(value))}
        >
          {/* Sticks under the 52 px top bar (plus the notch) while the page scrolls. */}
          <div className="sticky top-[calc(52px+env(safe-area-inset-top))] z-20 bg-background">
            <TabsList
              className="w-full"
              aria-label={translate("crm.deals.stage_tabs")}
            >
              {dealStages.map((stage) => (
                <TabsTrigger
                  key={stage.value}
                  value={stage.value}
                  className="min-w-max"
                >
                  {stage.label}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {columns[stage.value]?.total ?? 0}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <TabsContent value={activeStageDef.value}>
            <DealColumn
              stage={activeStageDef}
              deals={dealsByStage[activeStageDef.value] ?? []}
              total={columns[activeStageDef.value]?.total ?? 0}
              isPending={columns[activeStageDef.value]?.isPending ?? true}
              hasMore={columns[activeStageDef.value]?.hasMore ?? false}
              isLoadingMore={
                columns[activeStageDef.value]?.isLoadingMore ?? false
              }
              stages={dealStages}
              onMove={moveToStage}
              onLoadMore={() => loadMore(activeStageDef.value)}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,10.5rem),1fr))]">
          {dealStages.map((stage) => (
            <DealColumn
              stage={stage}
              deals={dealsByStage[stage.value] ?? []}
              total={columns[stage.value]?.total ?? 0}
              isPending={columns[stage.value]?.isPending ?? true}
              hasMore={columns[stage.value]?.hasMore ?? false}
              isLoadingMore={columns[stage.value]?.isLoadingMore ?? false}
              stages={dealStages}
              onMove={moveToStage}
              onLoadMore={() => loadMore(stage.value)}
              key={stage.value}
            />
          ))}
        </div>
      )}
    </DragDropContext>
  );
};

const updateDealStageLocal = (
  sourceDeal: Deal,
  source: { stage: string; index: number },
  destination: {
    stage: string;
    index?: number; // undefined if dropped after the last item
  },
  dealsByStage: DealsByStage,
) => {
  if (source.stage === destination.stage) {
    // moving deal inside the same column
    const column = dealsByStage[source.stage];
    column.splice(source.index, 1);
    column.splice(destination.index ?? column.length + 1, 0, sourceDeal);
    return {
      ...dealsByStage,
      [destination.stage]: column,
    };
  } else {
    // moving deal across columns
    const sourceColumn = dealsByStage[source.stage];
    const destinationColumn = dealsByStage[destination.stage];
    sourceColumn.splice(source.index, 1);
    destinationColumn.splice(
      destination.index ?? destinationColumn.length + 1,
      0,
      sourceDeal,
    );
    return {
      ...dealsByStage,
      [source.stage]: sourceColumn,
      [destination.stage]: destinationColumn,
    };
  }
};
