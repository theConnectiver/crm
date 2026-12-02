import { useEffect, useState } from "react";

/**
 * True while the element is narrower than `maxWidth` px. The contact list sits
 * next to a side navigation of variable width, so the room it has depends on
 * its own box, not on the window: below this width the filters leave the row
 * and the rows become cards, so nothing is cut and the page never scrolls
 * sideways.
 */
export const useNarrowContainer = (
  element: HTMLElement | null,
  maxWidth: number,
): boolean => {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    if (!element) return;
    const measure = () => setNarrow(element.clientWidth < maxWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, maxWidth]);

  return narrow;
};
