import { useQuery } from "@tanstack/react-query";

import { createApprovalsApi } from "./approvalsApi";

const api = createApprovalsApi();
const REFRESH_MS = 60_000;

/** Number of actions waiting for a decision, for the badge of the sidebar entry. */
export const usePendingCount = (enabled = true): number => {
  const { data } = useQuery({
    queryKey: ["approvals", "pending-count"],
    queryFn: async () => (await api.list("pending")).length,
    enabled,
    refetchInterval: REFRESH_MS,
    retry: false,
  });
  return data ?? 0;
};
