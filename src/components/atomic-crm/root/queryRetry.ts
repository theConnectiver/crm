import { QueryClient } from "@tanstack/react-query";

const MAX_RETRIES = 2;
const RETRYABLE_CLIENT_STATUSES = [408, 429];

const statusOf = (error: unknown): number | undefined => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
};

/**
 * Query retry policy: a 4xx answer is final (except 408 and 429), so it shows
 * at once instead of after the default retries. 5xx and network errors keep
 * at most two retries.
 */
export const shouldRetry = (failureCount: number, error: unknown): boolean => {
  const status = statusOf(error);
  if (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    !RETRYABLE_CLIENT_STATUSES.includes(status)
  ) {
    return false;
  }
  return failureCount < MAX_RETRIES;
};

export const createCrmQueryClient = (persisted: boolean) =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        ...(persisted && {
          gcTime: 1000 * 60 * 60 * 24, // 24 hours
          networkMode: "offlineFirst" as const,
        }),
      },
      mutations: {
        retry: false,
        ...(persisted && { networkMode: "offlineFirst" as const }),
      },
    },
  });
