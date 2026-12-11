import { useCallback } from "react";
import { useSearchParams } from "react-router";

import { SPLIT_MIN_WIDTH, useMinWidth } from "./useMinWidth";

const PARAM = "preview";

/**
 * The record shown beside a list. It lives in the URL (`?preview=<id>`) so a
 * reload or a shared link opens the same pane. `enabled` is false below
 * 1024 px, where the list keeps navigating page by page.
 */
export const usePreviewId = () => {
  const enabled = useMinWidth(SPLIT_MIN_WIDTH);
  const [params, setParams] = useSearchParams();
  const id = enabled ? params.get(PARAM) : null;
  const select = useCallback(
    (next: string | number | null) => {
      setParams(
        (prev) => {
          const copy = new URLSearchParams(prev);
          if (next === null) copy.delete(PARAM);
          else copy.set(PARAM, String(next));
          return copy;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return { enabled, id, select };
};

/** A plain left click selects the row; modified clicks keep opening the page. */
export const previewClick =
  (
    enabled: boolean,
    select: (id: string | number) => void,
    id: string | number,
  ) =>
  (event: {
    button: number;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    preventDefault: () => void;
  }) => {
    if (!enabled) return;
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    select(id);
  };
