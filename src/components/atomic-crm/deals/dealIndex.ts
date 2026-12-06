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
  // dataProvider.update() does not touch the cache.
  const shifted = new Map(
    deals.map((d) => [d.id, { ...d, index: d.index + delta }]),
  );
  queryClient.setQueriesData<GetListResult | undefined>(
    { queryKey: ["deals", "getList"] },
    (res) =>
      res && {
        ...res,
        data: res.data.map((d: Deal) => shifted.get(d.id) ?? d),
      },
    { updatedAt: Date.now() },
  );
};
