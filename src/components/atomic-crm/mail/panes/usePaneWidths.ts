import { useCallback, useState } from "react";
import {
  DEFAULT_WIDTHS,
  fitWidths,
  readWidths,
  saveWidths,
  storageKey,
  type PaneName,
  type PaneWidths,
} from "./paneWidths";

/**
 * Widths of the folder and list panes, remembered per signed-in user.
 * `resize` moves one pane (clamped to its limits and to `total`, the room the
 * screen has); `reset` puts that pane back to its default width.
 */
export const usePaneWidths = (
  userId: string | number | undefined,
  total?: number,
  folded = false,
) => {
  const key = storageKey(userId);
  const [state, setState] = useState(() => ({
    key,
    widths: readWidths(key),
  }));
  // The identity can arrive after the first render: read its own widths then.
  const stored = state.key === key ? state.widths : readWidths(key);
  if (state.key !== key) setState({ key, widths: stored });
  // Always fitted to the live container width, so the reader keeps its minimum
  // whatever was saved on another screen or before the window shrank.
  const current = fitWidths(stored, total, folded);

  const commit = useCallback(
    (next: PaneWidths) => {
      setState({ key, widths: next });
      saveWidths(key, next);
    },
    [key],
  );

  const resize = (name: PaneName, width: number) =>
    commit(fitWidths({ ...current, [name]: width }, total, folded));
  const reset = (name: PaneName) =>
    commit({ ...stored, [name]: DEFAULT_WIDTHS[name] });

  return { widths: current, resize, reset };
};
