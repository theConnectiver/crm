import { useTranslate } from "ra-core";
import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";
import { IconAction } from "../misc/IconAction";
import {
  SIZES,
  sizeFromWidth,
  type DashboardLayout,
  type WidgetId,
  type WidgetSize,
} from "./dashboardLayout";

const GAP = 24;

// The two tallest ones are the only cards that grow with their content, so the
// empty and error states inside a card are shortened.
const FRAME =
  "relative flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:gap-2 max-md:p-4 [&_[data-slot=empty-state]]:items-start [&_[data-slot=empty-state]]:p-0 [&_[data-slot=empty-state]]:text-left [&_[data-slot=empty-icon]]:hidden [&_[data-slot=empty-state]_p]:text-sm [&_[data-slot=empty-state]_p]:font-normal [&_[data-slot=empty-state]_p]:text-muted-foreground [&_[role=alert]]:py-4";

const SPAN: Record<WidgetSize, string> = {
  S: "",
  M: "md:col-span-2",
  L: "col-span-full",
};

const nextSize = (size: WidgetSize): WidgetSize =>
  SIZES[(SIZES.indexOf(size) + 1) % SIZES.length];

export type WidgetDef = {
  id: WidgetId;
  title: string;
  /** Extra classes for the card (the activity links need 44 px on a phone). */
  className?: string;
  content: ReactNode;
};

/** Row span of a masonry item: its height in 1 px rows, plus the gap under it. */
const useRowSpan = () => {
  const ref = useRef<HTMLElement>(null);
  const [span, setSpan] = useState(1);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setSpan(Math.ceil(node.offsetHeight) + GAP);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, span };
};

type FrameProps = {
  widget: WidgetDef;
  size: WidgetSize;
  grid: React.RefObject<HTMLDivElement | null>;
  onSize: (size: WidgetSize) => void;
  onDrop: (from: WidgetId, to: WidgetId) => void;
};

const WidgetFrame = ({ widget, size, grid, onSize, onDrop }: FrameProps) => {
  const translate = useTranslate();
  const { ref, span } = useRowSpan();
  const [over, setOver] = useState(false);
  const sizeName = translate(`crm.home.size.${size}`);

  const startResize = (event: PointerEvent<HTMLSpanElement>) => {
    const host = grid.current;
    const card = ref.current;
    if (!host || !card) return;
    event.preventDefault();
    const columns =
      getComputedStyle(host).gridTemplateColumns.split(" ").length;
    const columnWidth = (host.clientWidth - GAP * (columns - 1)) / columns;
    const startX = event.clientX;
    const startWidth = card.offsetWidth;
    let current = size;
    const move = (e: globalThis.PointerEvent) => {
      const next = sizeFromWidth(
        startWidth + e.clientX - startX,
        columnWidth,
        GAP,
      );
      if (next !== current) {
        current = next;
        onSize(next);
      }
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <div
      data-widget={widget.id}
      data-size={size}
      style={{ gridRow: `span ${span}` }}
      className={cn("min-w-0", SPAN[size])}
      onDragOver={(event: DragEvent) => {
        if (!event.dataTransfer.types.includes("text/x-home-widget")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event: DragEvent) => {
        setOver(false);
        const from = event.dataTransfer.getData("text/x-home-widget");
        if (!from) return;
        event.preventDefault();
        onDrop(from as WidgetId, widget.id);
      }}
    >
      <section
        ref={ref}
        aria-labelledby={`home-${widget.id}`}
        className={cn(
          FRAME,
          "group/widget",
          over && "ring-2 ring-ring",
          widget.className,
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={`home-${widget.id}`} className="text-lg font-semibold">
            {widget.title}
          </h2>
          <div className="flex shrink-0 items-center gap-1 opacity-60 transition-opacity group-focus-within/widget:opacity-100 group-hover/widget:opacity-100 max-md:hidden">
            <IconAction
              action="resizeWidget"
              label={translate("crm.home.resize", {
                title: widget.title,
                size: sizeName,
              })}
              data-testid={`home-resize-${widget.id}`}
              onClick={() => onSize(nextSize(size))}
            />
            <IconAction
              action="dragHandle"
              label={translate("crm.home.move", { title: widget.title })}
              draggable
              className="cursor-grab"
              onDragStart={(event: DragEvent) => {
                event.dataTransfer.setData("text/x-home-widget", widget.id);
                event.dataTransfer.effectAllowed = "move";
                if (ref.current)
                  event.dataTransfer.setDragImage(ref.current, 16, 16);
              }}
            />
          </div>
        </div>
        {widget.content}
        <span
          aria-hidden="true"
          data-testid={`home-corner-${widget.id}`}
          onPointerDown={startResize}
          className="absolute right-1 bottom-1 size-5 cursor-nwse-resize touch-none rounded-br-xl text-muted-foreground/40 opacity-0 transition-opacity group-hover/widget:opacity-100 max-md:hidden"
        >
          <svg
            viewBox="0 0 20 20"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <path d="M16 8 8 16M16 13l-3 3" />
          </svg>
        </span>
      </section>
    </div>
  );
};

/**
 * The widgets of the start page in a masonry: a grid of 1 px rows where each
 * card spans the rows of its own height, so a short card never leaves a hole
 * under it. 4 / 3 / 2 / 1 columns from 1600 / 1280 / 768 px.
 */
export const DashboardGrid = ({
  widgets,
  layout,
  onSize,
  onMove,
}: {
  widgets: WidgetDef[];
  layout: DashboardLayout;
  onSize: (id: WidgetId, size: WidgetSize) => void;
  onMove: (from: WidgetId, to: WidgetId) => void;
}) => {
  const grid = useRef<HTMLDivElement>(null);
  const byId = new Map(widgets.map((widget) => [widget.id, widget]));
  return (
    <div
      ref={grid}
      data-testid="home-widgets"
      className="grid grid-flow-dense auto-rows-[1px] grid-cols-1 gap-x-6 min-[768px]:grid-cols-2 min-[1280px]:grid-cols-3 min-[1600px]:grid-cols-4"
    >
      {layout.order.map((id) => {
        const widget = byId.get(id);
        return widget ? (
          <WidgetFrame
            key={id}
            widget={widget}
            size={layout.sizes[id]}
            grid={grid}
            onSize={(size) => onSize(id, size)}
            onDrop={onMove}
          />
        ) : null;
      })}
    </div>
  );
};
