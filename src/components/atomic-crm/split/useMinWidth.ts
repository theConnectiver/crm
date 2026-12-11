import { useEffect, useState } from "react";

/** True from `px` up; follows the window as it is resized. */
export const useMinWidth = (px: number): boolean => {
  const query = `(min-width: ${px}px)`;
  const [matches, setMatches] = useState(
    () => window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener("change", onChange);
    onChange();
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
};

/** Below this width the screens keep their page-by-page navigation. */
export const SPLIT_MIN_WIDTH = 1024;
