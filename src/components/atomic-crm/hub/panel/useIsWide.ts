import { useSyncExternalStore } from "react";

/** From this width the side panel is a column; under it, a button opens a sheet. */
export const WIDE_QUERY = "(min-width: 1280px)";

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const getSnapshot = () => window.matchMedia(WIDE_QUERY).matches;

export const useIsWide = () => useSyncExternalStore(subscribe, getSnapshot);
