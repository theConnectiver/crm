import type { QueryClient } from "@tanstack/react-query";
import type { DataProvider, GetListResult } from "ra-core";

import type { Deal } from "../types";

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

/**
 * Makes the non-archived deals of a stage dense again (index == position, from
 * 0), keeping their order. Reads the stage fresh, so it repairs whatever a
 * drop, an undo or a concurrent move left behind. Failures are thrown.
 */
export const compactStageIndexes = async (
  dataProvider: Pick<DataProvider, "getList" | "update">,
  queryClient: QueryClient,
  stage: string,
): Promise<void> => {
  const { data } = await dataProvider.getList<Deal>("deals", {
    // One page holds a whole stage, as on the board.
    pagination: { page: 1, perPage: 1000 },
    sort: { field: "index", order: "ASC" },
    filter: { stage, "archived_at@is": null },
  });
  const moved = [...data]
    .sort((a, b) => a.index - b.index || Number(a.id) - Number(b.id))
    .flatMap((deal, position) =>
      deal.index === position ? [] : [{ ...deal, index: position }],
    );
  const results = await Promise.allSettled(
    moved.map((deal) =>
      dataProvider.update("deals", {
        id: deal.id,
        data: { index: deal.index },
        previousData: data.find((d) => d.id === deal.id),
      }),
    ),
  );
  // Patch the cache with the updates that went through, then report the first failure.
  patchCachedDeals(
    queryClient,
    new Map(
      moved.flatMap((deal, i) =>
        results[i].status === "fulfilled" ? [[deal.id, deal] as const] : [],
      ),
    ),
  );
  const failure = results.find((r) => r.status === "rejected");
  if (failure) throw failure.reason;
};
