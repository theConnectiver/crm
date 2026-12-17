import { useGetList } from "ra-core";

import type { Deal } from "../types";
import { CLOSED_STAGES } from "./useHomeCounts";

/** Deals shown in the cockpit: a small cap, the rest is one click away on the board. */
export const DEALS_CAP = 5;
// A little more than the cap, so closed deals dropped client side still leave enough.
const FETCH_SIZE = 20;

const base = {
  pagination: { page: 1, perPage: FETCH_SIZE },
  sort: { field: "expected_closing_date", order: "ASC" as const },
};
const OPEN = {
  "archived_at@is": null,
  "stage@nin": `(${CLOSED_STAGES.join(",")})`,
};

/**
 * Open deals whose next step needs action: the expected closing date is past
 * (overdue) or was never set (missing). Two small server-side queries, merged.
 */
export const useDealsToAct = (todayStart: string) => {
  const overdue = useGetList<Deal>("deals", {
    ...base,
    filter: { ...OPEN, "expected_closing_date@lt": todayStart },
  });
  const missing = useGetList<Deal>("deals", {
    ...base,
    filter: { ...OPEN, "expected_closing_date@is": null },
  });
  const isOpen = (deal: Deal) => !CLOSED_STAGES.includes(deal.stage);
  const late = (overdue.data ?? []).filter(
    (deal) =>
      isOpen(deal) &&
      deal.expected_closing_date != null &&
      deal.expected_closing_date < todayStart,
  );
  const undated = (missing.data ?? []).filter(
    (deal) => isOpen(deal) && deal.expected_closing_date == null,
  );
  return {
    isPending: overdue.isPending || missing.isPending,
    error: overdue.error ?? missing.error,
    refetch: () => {
      void overdue.refetch();
      void missing.refetch();
    },
    // The two filters never overlap, so the server totals add up to the true count.
    total: (overdue.total ?? 0) + (missing.total ?? 0),
    deals: [
      ...late.map((deal) => ({ deal, reason: "overdue" as const })),
      ...undated.map((deal) => ({ deal, reason: "missing" as const })),
    ].slice(0, DEALS_CAP),
  };
};
