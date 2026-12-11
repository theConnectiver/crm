import { useCallback, useEffect, useState } from "react";

import {
  clamp,
  clearStoredSize,
  readStoredSize,
  storedFlag,
  writeStoredFlag,
  writeStoredSize,
} from "../split/splitStorage";

export const SIDEBAR_WIDTH_KEY = "cosmo.sidebar.width";
export const SIDEBAR_COLLAPSED_KEY = "cosmo.sidebar.collapsed";
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 360;
export const SIDEBAR_DEFAULT = 232;
export const SIDEBAR_RAIL = 64;
/** Room the page keeps beside the sidebar. */
const MIN_PAGE = 480;

const maxForViewport = (viewport: number) =>
  Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, viewport - MIN_PAGE));

/** Sidebar width and rail mode, both kept in localStorage. */
export const useSidebarState = () => {
  const [width, setWidth] = useState(() =>
    readStoredSize(
      SIDEBAR_WIDTH_KEY,
      SIDEBAR_MIN,
      SIDEBAR_MAX,
      SIDEBAR_DEFAULT,
    ),
  );
  const [collapsed, setCollapsed] = useState(() =>
    storedFlag(SIDEBAR_COLLAPSED_KEY, false),
  );
  const [viewport, setViewport] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewport(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const max = maxForViewport(viewport);
  const preview = useCallback(
    (next: number) => setWidth(clamp(next, SIDEBAR_MIN, max)),
    [max],
  );
  const commit = useCallback(
    (next: number) => {
      const value = clamp(next, SIDEBAR_MIN, max);
      setWidth(value);
      writeStoredSize(SIDEBAR_WIDTH_KEY, value);
    },
    [max],
  );
  const reset = useCallback(() => {
    clearStoredSize(SIDEBAR_WIDTH_KEY);
    setWidth(SIDEBAR_DEFAULT);
  }, []);
  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      writeStoredFlag(SIDEBAR_COLLAPSED_KEY, !prev);
      return !prev;
    });
  }, []);
  return {
    width: Math.min(width, max),
    max,
    collapsed,
    preview,
    commit,
    reset,
    toggle,
  };
};
