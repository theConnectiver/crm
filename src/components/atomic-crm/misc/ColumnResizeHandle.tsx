import { useTranslate } from "ra-core";
import { useEffect, useRef, useState } from "react";

import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from "./columnWidth";

/** Width in px that one arrow key press adds to or removes from a column. */
const RESIZE_KEY_STEP = 16;

/**
 * The right edge of a header cell (which must be `relative`): a press and a
 * move (mouse or finger) resizes the column, the left and right arrow keys do
 * too once it has focus, and a double click restores the automatic width. The
 * pointer is captured, so the move keeps working outside the edge. Without a
 * `width` (column still automatic) the rendered width of the header cell is
 * measured, so the first resize starts from what is on screen.
 */
export const ColumnResizeHandle = ({
  label,
  width,
  messageKey = "crm.contact_grid.resize",
  min = MIN_COLUMN_WIDTH,
  max = MAX_COLUMN_WIDTH,
  onResize,
  onAuto,
}: {
  label: string;
  /** Translation key of the accessible name, given `column: label`. */
  messageKey?: string;
  width?: number;
  /** Bounds shown to assistive technology; the caller still clamps. */
  min?: number;
  max?: number;
  onResize: (width: number) => void;
  onAuto?: () => void;
}) => {
  const translate = useTranslate();
  const start = useRef<{ x: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<number>();
  const measure = () =>
    Math.round(ref.current?.parentElement?.getBoundingClientRect().width ?? 0);
  useEffect(() => {
    if (width === undefined) setMeasured(measure());
  }, [width]);
  const current = () => width ?? measure();
  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label={translate(messageKey, { column: label })}
      aria-valuenow={width ?? measured}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onKeyDown={(event) => {
        const delta =
          event.key === "ArrowRight"
            ? RESIZE_KEY_STEP
            : event.key === "ArrowLeft"
              ? -RESIZE_KEY_STEP
              : 0;
        if (delta) {
          event.preventDefault();
          onResize(current() + delta);
        }
      }}
      onDoubleClick={onAuto}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start.current = { x: event.clientX, width: current() };
      }}
      onPointerMove={(event) => {
        if (start.current) {
          onResize(start.current.width + event.clientX - start.current.x);
        }
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onPointerCancel={() => {
        start.current = null;
      }}
      className="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none after:absolute after:inset-y-2 after:right-0 after:w-px after:bg-border hover:after:bg-foreground/40 focus-visible:outline-2 focus-visible:outline-ring max-md:hidden pointer-coarse:min-h-11 pointer-coarse:w-11"
    />
  );
};
