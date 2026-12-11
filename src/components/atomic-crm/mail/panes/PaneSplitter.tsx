import { useTranslate } from "ra-core";
import { useRef, type PointerEvent } from "react";

/**
 * A vertical draggable divider between two panes. Pointer and touch only: a
 * double click puts the pane back to its default width. `onResize` receives
 * the pane's new width while the pointer moves.
 */
export const PaneSplitter = ({
  label,
  width,
  onResize,
  onReset,
}: {
  label: string;
  /** Current width of the pane on the left of the splitter. */
  width: number;
  onResize: (width: number) => void;
  onReset: () => void;
}) => {
  const translate = useTranslate();
  const drag = useRef<{ x: number; width: number } | null>(null);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) {
      onResize(drag.current.width + event.clientX - drag.current.x);
    }
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      title={translate("crm.mail.panes.resize_hint")}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        drag.current = { x: event.clientX, width };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      className="group relative -mx-1 w-2 shrink-0 cursor-col-resize touch-none select-none"
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-[background-color,width] duration-[var(--dur-fast)] group-hover:w-0.5 group-hover:bg-brand group-active:w-0.5 group-active:bg-brand"
      />
    </div>
  );
};
