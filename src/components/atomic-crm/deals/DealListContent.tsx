import {
  DragDropContext,
  type DragStart,
  type DragUpdate,
  type DropResult,
  type ResponderProvided,
} from "@hello-pangea/dnd";
import isEqual from "lodash/isEqual";
import {
  useDataProvider,
  useListContext,
  useNotify,
  useTranslate,
  type DataProvider,
} from "ra-core";
import { useEffect, useState } from "react";

import type { Deal } from "../types";
import { DealColumn } from "./DealColumn";
import type { DealsByStage } from "./stages";
import { getDealsByStage } from "./stages";
import { useDealStages } from "./useDealPipeline";

// The page CSP lets a <style> run only with the nonce of the response; the
// drag-and-drop library injects its own <style> elements and takes it here.
const cspNonce = () =>
  document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce || undefined;

export const DealListContent = () => {
  const { stages: dealStages, isPending: stagesPending } = useDealStages();
  const { data: unorderedDeals, isPending, refetch } = useListContext<Deal>();
  const dataProvider = useDataProvider();
  const notify = useNotify();
  const translate = useTranslate();

  const [dealsByStage, setDealsByStage] = useState<DealsByStage>(
    getDealsByStage([], dealStages),
  );

  useEffect(() => {
    if (unorderedDeals) {
      const newDealsByStage = getDealsByStage(unorderedDeals, dealStages);
      if (!isEqual(newDealsByStage, dealsByStage)) {
        setDealsByStage(newDealsByStage);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unorderedDeals, dealStages]);

  if (isPending || stagesPending) return null;

  const move = (
    source: { droppableId: string; index: number },
    destination: { droppableId: string; index: number },
  ) => {
    if (
      destination.droppableId === source.droppableId &&
      destination.index === source.index
    ) {
      return;
    }

    const sourceStage = source.droppableId;
    const destinationStage = destination.droppableId;
    const sourceDeal = dealsByStage[sourceStage][source.index]!;
    const destinationDeal = dealsByStage[destinationStage][
      destination.index
    ] ?? {
      stage: destinationStage,
      index: undefined, // undefined if dropped after the last item
    };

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
    updateDealStage(sourceDeal, destinationDeal, dataProvider)
      .catch(() => notify(translate("crm.deals.move_error"), { type: "error" }))
      .then(() => {
        refetch();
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
    move(source, destination);
  };

  // The finger-friendly way to move a deal: the stage select of its row. The
  // deal goes to the end of the chosen stage.
  const moveToStage = (deal: Deal, stage: string) => {
    const source = Object.entries(dealsByStage).find(([, deals]) =>
      deals.some((d) => d.id === deal.id),
    );
    if (!source || source[0] === stage) return;
    move(
      {
        droppableId: source[0],
        index: source[1].findIndex((d) => d.id === deal.id),
      },
      { droppableId: stage, index: dealsByStage[stage]?.length ?? 0 },
    );
  };

  return (
    <DragDropContext
      onDragStart={onDragStart}
      onDragUpdate={onDragUpdate}
      onDragEnd={onDragEnd}
      nonce={cspNonce()}
      dragHandleUsageInstructions={translate("crm.deals.drag_instructions")}
    >
      <div className="grid gap-x-6 gap-y-8 [grid-template-columns:repeat(auto-fit,minmax(min(100%,10.5rem),1fr))]">
        {dealStages.map((stage) => (
          <DealColumn
            stage={stage}
            deals={dealsByStage[stage.value] ?? []}
            stages={dealStages}
            onMove={moveToStage}
            key={stage.value}
          />
        ))}
      </div>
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

const updateDealStage = async (
  source: Deal,
  destination: {
    stage: string;
    index?: number; // undefined if dropped after the last item
  },
  dataProvider: DataProvider,
) => {
  if (source.stage === destination.stage) {
    // moving deal inside the same column
    // Fetch all the deals in this stage (because the list may be filtered, but we need to update even non-filtered deals)
    const { data: columnDeals } = await dataProvider.getList("deals", {
      sort: { field: "index", order: "ASC" },
      pagination: { page: 1, perPage: 100 },
      filter: { stage: source.stage },
    });
    const destinationIndex = destination.index ?? columnDeals.length + 1;

    if (source.index > destinationIndex) {
      // deal moved up, eg
      // dest   src
      //  <------
      // [4, 7, 23, 5]
      await Promise.all([
        // for all deals between destinationIndex and source.index, increase the index
        ...columnDeals
          .filter(
            (deal) =>
              deal.index >= destinationIndex && deal.index < source.index,
          )
          .map((deal) =>
            dataProvider.update("deals", {
              id: deal.id,
              data: { index: deal.index + 1 },
              previousData: deal,
            }),
          ),
        // for the deal that was moved, update its index
        dataProvider.update("deals", {
          id: source.id,
          data: { index: destinationIndex },
          previousData: source,
        }),
      ]);
    } else {
      // deal moved down, e.g
      // src   dest
      //  ------>
      // [4, 7, 23, 5]
      await Promise.all([
        // for all deals between source.index and destinationIndex, decrease the index
        ...columnDeals
          .filter(
            (deal) =>
              deal.index <= destinationIndex && deal.index > source.index,
          )
          .map((deal) =>
            dataProvider.update("deals", {
              id: deal.id,
              data: { index: deal.index - 1 },
              previousData: deal,
            }),
          ),
        // for the deal that was moved, update its index
        dataProvider.update("deals", {
          id: source.id,
          data: { index: destinationIndex },
          previousData: source,
        }),
      ]);
    }
  } else {
    // moving deal across columns
    // Fetch all the deals in both stages (because the list may be filtered, but we need to update even non-filtered deals)
    const [{ data: sourceDeals }, { data: destinationDeals }] =
      await Promise.all([
        dataProvider.getList("deals", {
          sort: { field: "index", order: "ASC" },
          pagination: { page: 1, perPage: 100 },
          filter: { stage: source.stage },
        }),
        dataProvider.getList("deals", {
          sort: { field: "index", order: "ASC" },
          pagination: { page: 1, perPage: 100 },
          filter: { stage: destination.stage },
        }),
      ]);
    const destinationIndex = destination.index ?? destinationDeals.length + 1;

    await Promise.all([
      // decrease index on the deals after the source index in the source columns
      ...sourceDeals
        .filter((deal) => deal.index > source.index)
        .map((deal) =>
          dataProvider.update("deals", {
            id: deal.id,
            data: { index: deal.index - 1 },
            previousData: deal,
          }),
        ),
      // increase index on the deals after the destination index in the destination columns
      ...destinationDeals
        .filter((deal) => deal.index >= destinationIndex)
        .map((deal) =>
          dataProvider.update("deals", {
            id: deal.id,
            data: { index: deal.index + 1 },
            previousData: deal,
          }),
        ),
      // change the dragged deal to take the destination index and column
      dataProvider.update("deals", {
        id: source.id,
        data: {
          index: destinationIndex,
          stage: destination.stage,
        },
        previousData: source,
      }),
    ]);
  }
};
