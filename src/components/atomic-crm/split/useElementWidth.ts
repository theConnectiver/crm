import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * The live content width of an element, measured before the first paint and
 * kept current by a ResizeObserver. `null` until the element is mounted.
 */
export const useElementWidth = (
  ref: RefObject<HTMLElement | null>,
): number | null => {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(element.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
};
