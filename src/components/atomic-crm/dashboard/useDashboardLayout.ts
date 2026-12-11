import { useGetIdentity } from "ra-core";
import { useCallback, useState } from "react";

import {
  DEFAULT_LAYOUT,
  layoutStorageKey,
  moveWidget,
  parseLayout,
  setWidgetSize,
  type DashboardLayout,
  type WidgetId,
  type WidgetSize,
} from "./dashboardLayout";

const read = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the layout then lasts for this visit only.
  }
};

/**
 * The start page layout of the signed-in user, kept in the browser under a key
 * of that user (the server has no preferences endpoint).
 */
export const useDashboardLayout = () => {
  const { data: identity, isPending } = useGetIdentity();
  const key = layoutStorageKey(identity?.id);
  const [state, setState] = useState<{ key: string; layout: DashboardLayout }>({
    key: "",
    layout: DEFAULT_LAYOUT,
  });
  // Re-read when the identity arrives or changes.
  const layout =
    state.key === key
      ? state.layout
      : isPending
        ? DEFAULT_LAYOUT
        : parseLayout(read(key));
  const commit = useCallback(
    (next: DashboardLayout | null) => {
      write(key, next ? JSON.stringify(next) : null);
      setState({ key, layout: next ?? DEFAULT_LAYOUT });
    },
    [key],
  );
  return {
    layout,
    setSize: (id: WidgetId, size: WidgetSize) =>
      commit(setWidgetSize(layout, id, size)),
    move: (id: WidgetId, target: WidgetId) =>
      commit(moveWidget(layout, id, target)),
    reset: () => commit(null),
    isCustom: layout !== DEFAULT_LAYOUT,
  };
};
