import { useEffect, useRef, useState } from "react";

const MIN_HEIGHT = 120;
const MAX_HEIGHT = 20000;
const MESSAGE_TYPE = "crm-mail-height";

/**
 * Height of a sandboxed mail frame, reported by the frame itself with
 * postMessage (the frame is an opaque origin, its document is unreadable).
 * Only messages from this frame's window with the expected type and a finite
 * number are used; the value is clamped.
 */
export const useIframeAutoHeight = (minHeight = MIN_HEIGHT) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      const data = event.data as { type?: unknown; height?: unknown } | null;
      if (data?.type !== MESSAGE_TYPE) return;
      if (typeof data.height !== "number" || !Number.isFinite(data.height))
        return;
      const next = Math.min(
        MAX_HEIGHT,
        Math.max(minHeight, Math.ceil(data.height)),
      );
      setHeight((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [minHeight]);

  return { frameRef, height };
};
