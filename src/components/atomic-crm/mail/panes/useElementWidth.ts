import { useEffect, useState } from "react";

/** Live width of an element, kept up to date by a ResizeObserver. */
export const useElementWidth = (element: HTMLElement | null) => {
  const [width, setWidth] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
};
