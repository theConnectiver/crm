import { useTranslate } from "ra-core";
import type { PointerEvent } from "react";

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
  // Moves and the release are followed on the document, so a fast drag that
  // leaves the thin handle keeps going.
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const origin = { x: event.clientX, width };
    const move = (e: globalThis.PointerEvent) =>
      onResize(origin.width + e.clientX - origin.x);
    const end = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", end);
      document.removeEventListener("pointercancel", end);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      title={translate("crm.mail.panes.resize_hint")}
      onPointerDown={start}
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
