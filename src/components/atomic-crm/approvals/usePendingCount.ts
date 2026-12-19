import { useQuery } from "@tanstack/react-query";

import { createApprovalsApi, type ApprovalsApi } from "./approvalsApi";

const defaultApi = createApprovalsApi();
const REFRESH_MS = 60_000;

/** The pending-action list: the badge and the page both read this query. */
export const PENDING_KEY = ["approvals", "list", "pending"] as const;
/** Every action, whatever its status (the history filters of the page). */
export const ALL_KEY = ["approvals", "list", "all"] as const;

/** Actions waiting for a decision; the stream refreshes it, the interval is the fallback. */
export const usePendingList = (
  api: ApprovalsApi = defaultApi,
  enabled = true,
) =>
  useQuery({
    queryKey: PENDING_KEY,
    queryFn: () => api.list("pending"),
    enabled,
    refetchInterval: REFRESH_MS,
    retry: false,
  });

/** The history of every status, only fetched for the non-pending filters. */
export const useAllActions = (api: ApprovalsApi = defaultApi, enabled = true) =>
  useQuery({
    queryKey: ALL_KEY,
    queryFn: () => api.list(),
    enabled,
    refetchInterval: REFRESH_MS,
    retry: false,
  });

/** Number of "En attente" rows, for the badge of the sidebar entry. */
export const usePendingCount = (
  enabled = true,
  api: ApprovalsApi = defaultApi,
): number => usePendingList(api, enabled).data?.length ?? 0;
