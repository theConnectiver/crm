import { useQueries, useQuery } from "@tanstack/react-query";
import { useDataProvider, useListContext } from "ra-core";
import { useCallback, useMemo, useState } from "react";

import type { Deal, DealStage } from "../types";

// Cards per column and per request: a column shows its first page at once and
// the next page each time its end scrolls into view.
export const DEAL_COLUMN_PAGE_SIZE = 25;

const SORT = { field: "index", order: "ASC" } as const;

export type DealColumnData = {
  deals: Deal[];
  // Non-archived deals of the stage on the server, not only the loaded ones.
  total: number;
  isPending: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
};

const columnFilter = (
  filterValues: Record<string, unknown>,
  stage: string,
) => ({
  ...filterValues,
  stage,
  // Archived deals are off the board.
  "archived_at@is": null,
});

/**
 * The board's cards, loaded per column: each stage asks for its first page,
 * then one more page each time `loadMore` is called for it. The list filters
 * apply to every column. Archived deals are off the board.
 */
export const useDealColumns = (stages: DealStage[]) => {
  const dataProvider = useDataProvider();
  const { filterValues } = useListContext();
  // Pages loaded per stage; a stage not listed has its first page only.
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});

  const plan = stages.flatMap((stage) =>
    Array.from({ length: pageCounts[stage.value] ?? 1 }, (_, index) => ({
      stage: stage.value,
      page: index + 1,
    })),
  );

  // Deals whose stage is not a column go to the first column, as before: one
  // query for all of them (there are normally none).
  const strayFilter = {
    ...filterValues,
    "stage@nin": `(${stages.map((stage) => stage.value).join(",")})`,
    "archived_at@is": null,
  };
  const strayPagination = { page: 1, perPage: 1000 };
  const strayResult = useQuery({
    queryKey: [
      "deals",
      "getList",
      { pagination: strayPagination, sort: SORT, filter: strayFilter },
    ],
    queryFn: () =>
      dataProvider.getList<Deal>("deals", {
        pagination: strayPagination,
        sort: SORT,
        filter: strayFilter,
      }),
    enabled: stages.length > 0,
  });

  const results = useQueries({
    queries: plan.map(({ stage, page }) => {
      const pagination = { page, perPage: DEAL_COLUMN_PAGE_SIZE };
      const filter = columnFilter(filterValues, stage);
      return {
        queryKey: ["deals", "getList", { pagination, sort: SORT, filter }],
        queryFn: () =>
          dataProvider.getList<Deal>("deals", {
            pagination,
            sort: SORT,
            filter,
          }),
      };
    }),
  });

  // Recomputed only when a page changes, so the board keeps its optimistic
  // local order between two server answers.
  const version = [
    stages.map((stage) => stage.value).join(","),
    `stray/${strayResult.status}/${strayResult.dataUpdatedAt}`,
    ...plan.map(
      (entry, i) =>
        `${entry.stage}/${entry.page}/${results[i].status}/${results[i].dataUpdatedAt}`,
    ),
  ].join("|");

  const columns = useMemo(() => {
    const byStage: Record<string, DealColumnData> = {};
    const strays = strayResult.data?.data ?? [];
    for (const [stageIndex, stage] of stages.entries()) {
      const pages = plan
        .map((entry, i) => ({ entry, result: results[i] }))
        .filter(({ entry }) => entry.stage === stage.value);
      const stageDeals = pages.flatMap(({ result }) => result.data?.data ?? []);
      const stageTotal = pages[0]?.result.data?.total ?? 0;
      const extra = stageIndex === 0 ? strays : [];
      const deals = [...stageDeals, ...extra];
      // The strays' server total, not only the ones loaded.
      const total =
        stageTotal + (stageIndex === 0 ? (strayResult.data?.total ?? 0) : 0);
      const last = pages[pages.length - 1]?.result;
      byStage[stage.value] = {
        deals,
        total,
        isPending: pages[0]?.result.isPending ?? true,
        hasMore: stageDeals.length < stageTotal,
        isLoadingMore: pages.length > 1 && (last?.isPending ?? false),
      };
    }
    return byStage;
    // The results are read through `version`, which changes with each page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const loadMore = useCallback((stage: string) => {
    setPageCounts((counts) => ({
      ...counts,
      [stage]: (counts[stage] ?? 1) + 1,
    }));
  }, []);

  // Every card of a stage, in board order, read from the server now: used
  // when a drop lands past the cards loaded so far.
  const readWholeStage = useCallback(
    async (stage: string): Promise<Deal[]> => {
      const total = columns[stage]?.total ?? 0;
      const { data } = await dataProvider.getList<Deal>("deals", {
        pagination: { page: 1, perPage: Math.max(total, 1) },
        sort: SORT,
        filter: columnFilter(filterValues, stage),
      });
      // The first column also holds the stray deals, ordered by index.
      const withStrays =
        stage === stages[0]?.value
          ? [...data, ...(strayResult.data?.data ?? [])].sort(
              (a, b) => a.index - b.index,
            )
          : data;
      return withStrays;
    },
    [columns, dataProvider, filterValues, stages, strayResult.data],
  );

  const loadedDeals = useMemo(
    () => stages.flatMap((stage) => columns[stage.value]?.deals ?? []),
    // `stages` only shapes the order; `version` says when the cards changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, version],
  );

  return { columns, loadedDeals, loadMore, readWholeStage };
};
