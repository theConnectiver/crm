import type { QueryClient } from "@tanstack/react-query";
import type { DataProvider, GetListResult } from "ra-core";

import type { Deal } from "../types";

const stageChains = new Map<string, Promise<unknown>>();

/**
 * Runs `task` after every earlier task of the same stage has settled (a failed
 * one does not block it), so each stage index read sees the previous write.
 */
export const enqueueStageTask = <T>(
  stage: string,
  task: () => Promise<T>,
): Promise<T> => {
  const previous = stageChains.get(stage) ?? Promise.resolve();
  const next = previous.then(task, task);
  const tail = next.catch(() => undefined);
  stageChains.set(stage, tail);
  void tail.then(() => {
    if (stageChains.get(stage) === tail) stageChains.delete(stage);
  });
  return next;
};

/**
 * Runs `task` once every given stage is free. The stages are taken in sorted
 * order, so two tasks locking the same pair in opposite orders cannot wait on
 * each other.
 */
export const enqueueStageTasks = <T>(
  stages: readonly string[],
  task: () => Promise<T>,
): Promise<T> =>
  [...new Set(stages)]
    .sort()
    .reduceRight<() => Promise<T>>(
      (inner, stage) => () => enqueueStageTask(stage, inner),
      task,
    )();

/**
 * Moves the given deals of one stage by `delta` positions (+1 makes room for a
 * new deal at index 0, -1 closes the gap it leaves), in the database and in the
 * cached lists. The board relies on a stage's indexes being dense from 0.
 */
export const shiftDealIndexes = async (
  dataProvider: Pick<DataProvider, "update">,
  queryClient: QueryClient,
  deals: readonly Deal[],
  delta: number,
): Promise<void> => {
  await Promise.all(
    deals.map((deal) =>
      dataProvider.update("deals", {
        id: deal.id,
        data: { index: deal.index + delta },
        previousData: deal,
      }),
    ),
  );
  patchCachedDeals(
    queryClient,
    new Map(deals.map((d) => [d.id, { ...d, index: d.index + delta }])),
  );
};

// dataProvider.update() does not touch the cache.
const patchCachedDeals = (
  queryClient: QueryClient,
  changed: Map<Deal["id"], Deal>,
) =>
  queryClient.setQueriesData<GetListResult | undefined>(
    { queryKey: ["deals", "getList"] },
    (res) =>
      res && {
        ...res,
        data: res.data.map((d: Deal) => changed.get(d.id) ?? d),
      },
    { updatedAt: Date.now() },
  );

const byPosition = (a: Deal, b: Deal) =>
  a.index - b.index || Number(a.id) - Number(b.id);

const STAGE_PAGE_SIZE = 1000;

/** The non-archived deals of a stage, read now, in board order. */
const readStage = async (
  dataProvider: Pick<DataProvider, "getList">,
  stage: string,
): Promise<Deal[]> => {
  // The API caps a page: read pages until the server total is reached.
  const data: Deal[] = [];
  for (let page = 1; ; page++) {
    const result = await dataProvider.getList<Deal>("deals", {
      pagination: { page, perPage: STAGE_PAGE_SIZE },
      sort: { field: "index", order: "ASC" },
      // Archived deals are off the board: never counted, never moved.
      filter: { stage, "archived_at@is": null },
    });
    data.push(...result.data);
    if (!result.data.length || data.length >= (result.total ?? 0)) break;
  }
  return [...data].sort(byPosition);
};

/**
 * Writes `ordered` as the whole stage: index == position from 0, and `stage`
 * for a card that comes from another stage. Only the rows that change are
 * written. The caches get the updates that went through, then the first
 * failure is thrown.
 */
const writeStageOrder = async (
  dataProvider: Pick<DataProvider, "update">,
  queryClient: QueryClient,
  stage: string,
  ordered: readonly Deal[],
): Promise<void> => {
  const changed = ordered.flatMap((deal, position) =>
    deal.index === position && deal.stage === stage
      ? []
      : [{ previous: deal, next: { ...deal, index: position, stage } }],
  );
  const results = await Promise.allSettled(
    changed.map(({ previous, next }) =>
      dataProvider.update("deals", {
        id: next.id,
        data:
          previous.stage === stage
            ? { index: next.index }
            : { index: next.index, stage },
        previousData: previous,
      }),
    ),
  );
  patchCachedDeals(
    queryClient,
    new Map(
      changed.flatMap(({ next }, i) =>
        results[i].status === "fulfilled" ? [[next.id, next] as const] : [],
      ),
    ),
  );
  const failure = results.find((r) => r.status === "rejected");
  if (failure) throw failure.reason;
};

/**
 * Makes the non-archived deals of a stage dense again (index == position, from
 * 0), keeping their order, with `firstId` (a deal just created) in front. Reads
 * the stage fresh, so it repairs whatever a drop, an undo or a concurrent move
 * left behind. Run it inside `enqueueStageTask`. Failures are thrown.
 */
export const compactStageIndexes = async (
  dataProvider: Pick<DataProvider, "getList" | "update">,
  queryClient: QueryClient,
  stage: string,
  firstId?: Deal["id"],
): Promise<void> => {
  const deals = await readStage(dataProvider, stage);
  await writeStageOrder(dataProvider, queryClient, stage, [
    ...deals.filter((d) => d.id === firstId),
    ...deals.filter((d) => d.id !== firstId),
  ]);
};

/**
 * Moves one deal to `toStage`, in front of the deal `beforeId` (the end of the
 * stage when `beforeId` is undefined or no longer in it), and leaves both
 * stages dense. Both stages are read inside the queued task, so the move is
 * computed on what the database holds when it runs, not on the board. Throws
 * when the deal is no longer in `fromStage`; a failed write repairs both
 * stages before the error is rethrown.
 */
export const moveDeal = (
  dataProvider: Pick<DataProvider, "getList" | "update">,
  queryClient: QueryClient,
  move: {
    dealId: Deal["id"];
    fromStage: string;
    toStage: string;
    beforeId?: Deal["id"];
  },
): Promise<void> => {
  const { dealId, fromStage, toStage, beforeId } = move;
  return enqueueStageTasks([fromStage, toStage], async () => {
    try {
      const source = await readStage(dataProvider, fromStage);
      const deal = source.find((d) => d.id === dealId);
      if (!deal) throw new Error(`Deal ${dealId} is not in stage ${fromStage}`);
      const target =
        fromStage === toStage ? source : await readStage(dataProvider, toStage);
      const rest = target.filter((d) => d.id !== dealId);
      const found = rest.findIndex((d) => d.id === beforeId);
      const position = found < 0 ? rest.length : found;
      await writeStageOrder(dataProvider, queryClient, toStage, [
        ...rest.slice(0, position),
        deal,
        ...rest.slice(position),
      ]);
      if (fromStage !== toStage) {
        await writeStageOrder(
          dataProvider,
          queryClient,
          fromStage,
          source.filter((d) => d.id !== dealId),
        );
      }
    } catch (error) {
      // A write that half went through must not leave a hole in either stage.
      for (const stage of new Set([fromStage, toStage])) {
        await compactStageIndexes(dataProvider, queryClient, stage).catch(
          () => undefined,
        );
      }
      throw error;
    }
  });
};
