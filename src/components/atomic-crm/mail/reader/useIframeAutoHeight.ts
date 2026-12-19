import { useCallback, useEffect, useRef, useState } from "react";

const MIN_HEIGHT = 120;

/**
 * Height that fits the document inside a sandboxed mail frame, so the page or
 * pane scrolls and the frame never does. Reading the document needs
 * `allow-same-origin`, which is safe here only because the frame never gets
 * `allow-scripts`. Follows late images and width changes.
 */
export const useIframeAutoHeight = () => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const stop = useRef<() => void>(undefined);

  const measure = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc?.documentElement) return;
    const next = Math.max(
      MIN_HEIGHT,
      Math.ceil(doc.documentElement.getBoundingClientRect().height),
    );
    setHeight((prev) => (prev === next ? prev : next));
  }, []);

  /** Wire to the frame's `onLoad`: measures, then keeps measuring. */
  const onLoad = useCallback(() => {
    stop.current?.();
    const doc = frameRef.current?.contentDocument;
    if (!doc?.body) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(doc.documentElement);
    observer.observe(doc.body);
    doc.querySelectorAll("img").forEach((img) => {
      img.addEventListener("load", measure);
    });
    stop.current = () => observer.disconnect();
  }, [measure]);

  useEffect(() => () => stop.current?.(), []);

  return { frameRef, height, onLoad };
};
