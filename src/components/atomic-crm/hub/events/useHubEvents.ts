import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { hubTimelineKey } from "../hubKeys";

/** The per-user event stream of the server (HUB-13). Same-origin: the session cookie goes with it. */
export const HUB_EVENTS_URL = "/api/events";

/**
 * Prefix of every conversation-list query (UI-44 keys its queries under it),
 * invalidated on each event.
 */
export const HUB_CONVERSATIONS_KEY = ["hub", "conversations"] as const;

/** Prefix of every timeline query of every contact. */
const HUB_TIMELINE_ROOT = ["hub", "timeline"] as const;

/** Polling period while the stream is not open: under the 20 s budget. */
export const POLL_MS = 15_000;
/** First reconnect delay; it doubles after each failure up to the cap. */
export const BACKOFF_START_MS = 1_000;
export const BACKOFF_MAX_MS = 30_000;
/** How long a stream must stay open before the reconnect delay is reset. */
export const STABLE_OPEN_MS = 60_000;

/**
 * The contact ids of a `mail.changed` payload, or null when the payload is not
 * the expected shape. Only integers are read; no other field is ever used.
 */
const parseContactIds = (raw: unknown): number[] | null => {
  let data: unknown;
  try {
    data = JSON.parse(String(raw));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const ids = (data as { contactIds?: unknown }).contactIds;
  if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) {
    return null;
  }
  return ids as number[];
};

/** Query key of the notification center (CAL-5), refreshed by `notification.new`. */
export const NOTIFICATIONS_KEY = ["notifications"] as const;

/** Prefix of every approval query (the "À valider" list and the sidebar badge). */
export const APPROVALS_KEY = ["approvals"] as const;

/** Prefix of every mail-module query (message lists, folder counters). */
const MAIL_KEY = ["mail"] as const;

const refreshAll = (queryClient: QueryClient): void => {
  void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
  void queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
  void queryClient.invalidateQueries({ queryKey: MAIL_KEY });
  void queryClient.invalidateQueries({ queryKey: HUB_TIMELINE_ROOT });
  void queryClient.invalidateQueries({ queryKey: HUB_CONVERSATIONS_KEY });
};

const onMailChanged = (queryClient: QueryClient, raw: unknown): void => {
  const ids = parseContactIds(raw);
  if (ids === null) return;
  // An empty list means "too many contacts changed": refetch everything.
  if (ids.length === 0) return refreshAll(queryClient);
  for (const id of ids) {
    void queryClient.invalidateQueries({ queryKey: hubTimelineKey(id) });
  }
  void queryClient.invalidateQueries({ queryKey: HUB_CONVERSATIONS_KEY });
  void queryClient.invalidateQueries({ queryKey: MAIL_KEY });
};

/**
 * Opens the stream and keeps it alive; returns the function that closes it.
 * Without `EventSource`, or while the stream is not open, the hub queries are
 * invalidated every `POLL_MS` (the polling fallback). A lost stream is closed
 * and reopened with a doubling delay, reset only once a stream stays open for `STABLE_OPEN_MS`; on reopen, one refresh catches up with
 * what was missed.
 */
export const openHubEvents = (queryClient: QueryClient): (() => void) => {
  let source: EventSource | null = null;
  let stopped = false;
  let wasLost = false;
  let delay = BACKOFF_START_MS;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let stableTimer: ReturnType<typeof setTimeout> | undefined;

  const startPolling = (): void => {
    if (pollTimer === undefined) {
      pollTimer = setInterval(() => refreshAll(queryClient), POLL_MS);
    }
  };
  const stopPolling = (): void => {
    clearInterval(pollTimer);
    pollTimer = undefined;
  };

  const connect = (): void => {
    if (stopped || typeof EventSource === "undefined") return;
    const next = new EventSource(HUB_EVENTS_URL);
    source = next;
    next.onopen = () => {
      if (source !== next) return;
      // Only a stream that stays open resets the delay: with more streams than
      // the server allows, evicted tabs would otherwise reconnect every second.
      clearTimeout(stableTimer);
      stableTimer = setTimeout(() => {
        delay = BACKOFF_START_MS;
      }, STABLE_OPEN_MS);
      stopPolling();
      if (wasLost) {
        wasLost = false;
        refreshAll(queryClient);
      }
    };
    next.addEventListener("mail.changed", (event) => {
      if (source !== next) return;
      onMailChanged(queryClient, (event as MessageEvent).data);
    });
    next.addEventListener("notification.new", () => {
      if (source !== next) return;
      void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    });
    next.addEventListener("approval.changed", () => {
      if (source !== next) return;
      void queryClient.invalidateQueries({ queryKey: APPROVALS_KEY });
    });
    next.onerror = () => {
      if (source !== next) return;
      clearTimeout(stableTimer);
      next.close();
      source = null;
      wasLost = true;
      startPolling();
      retryTimer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, BACKOFF_MAX_MS);
    };
  };

  startPolling();
  connect();

  return () => {
    stopped = true;
    stopPolling();
    clearTimeout(retryTimer);
    clearTimeout(stableTimer);
    source?.close();
    source = null;
  };
};

// One connection for the whole page: the hub and the conversation list may
// both call the hook, and the server keeps only 3 streams per user.
let shared: { refs: number; stop: () => void } | null = null;

/** Keeps the hub queries fresh from the event stream while the caller is mounted. */
export const useHubEvents = (): void => {
  const queryClient = useQueryClient();
  useEffect(() => {
    const mine = shared ?? { refs: 0, stop: openHubEvents(queryClient) };
    shared = mine;
    mine.refs += 1;
    return () => {
      mine.refs -= 1;
      if (mine.refs === 0) {
        mine.stop();
        if (shared === mine) shared = null;
      }
    };
  }, [queryClient]);
};
