import { useTranslate } from "ra-core";
import {
  useCallback,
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
import { placeMasonry, type Placement } from "./masonryPlacement";

const GAP = 24;

// The two tallest ones are the only cards that grow with their content, so the
// empty and error states inside a card are shortened.
const FRAME =
  "relative rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:p-4 [&_[data-slot=empty-state]]:items-start [&_[data-slot=empty-state]]:p-0 [&_[data-slot=empty-state]]:text-left [&_[data-slot=empty-icon]]:hidden [&_[data-slot=empty-state]_p]:text-sm [&_[data-slot=empty-state]_p]:font-normal [&_[data-slot=empty-state]_p]:text-muted-foreground [&_[role=alert]]:py-4";

const SPAN: Record<WidgetSize, number> = { S: 1, M: 2, L: Infinity };

/** 4 / 3 / 2 / 1 columns from 1600 / 1280 / 768 px of window width. */
const columnsFor = (width: number) =>
  width >= 1600 ? 4 : width >= 1280 ? 3 : width >= 768 ? 2 : 1;

const nextSize = (size: WidgetSize): WidgetSize =>
  SIZES[(SIZES.indexOf(size) + 1) % SIZES.length];

export type WidgetDef = {
  id: WidgetId;
  title: string;
  /** Extra classes for the card (the activity links need 44 px on a phone). */
  className?: string;
  content: ReactNode;
};

/**
 * The height a card has by its content alone (the card itself may be stretched
 * by the masonry): the content block plus the padding and border around it.
 */
const useNaturalHeight = (report: (height: number) => void) => {
  const section = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outer = section.current;
    const inner = content.current;
    if (!outer || !inner) return;
    const measure = () => {
      const style = getComputedStyle(outer);
      const chrome =
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      report(Math.ceil(inner.offsetHeight + chrome));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inner);
    return () => observer.disconnect();
  }, [report]);
  return { section, content };
};

type FrameProps = {
  widget: WidgetDef;
  size: WidgetSize;
  place: Placement | undefined;
  left: number;
  width: number;
  columnWidth: number;
  /** The widgets just before and after this one, for the move buttons. */
  before: WidgetId | undefined;
  after: WidgetId | undefined;
  onHeight: (id: WidgetId, height: number) => void;
  onSize: (size: WidgetSize) => void;
  onDrop: (from: WidgetId, to: WidgetId) => void;
};

const WidgetFrame = ({
  widget,
  size,
  place,
  left,
  width,
  columnWidth,
  before,
  after,
  onHeight,
  onSize,
  onDrop,
}: FrameProps) => {
  const translate = useTranslate();
  const id = widget.id;
  const report = useCallback(
    (height: number) => onHeight(id, height),
    [id, onHeight],
  );
  const { section: ref, content } = useNaturalHeight(report);
  const [over, setOver] = useState(false);
  const sizeName = translate(`crm.home.size.${size}`);

  const startResize = (event: PointerEvent<HTMLSpanElement>) => {
    const card = ref.current;
    if (!card) return;
    event.preventDefault();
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
      style={{
        position: "absolute",
        left,
        width,
        top: place?.top ?? 0,
        height: place?.height,
      }}
      className="min-w-0"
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
          "group/widget h-full",
          over && "ring-2 ring-ring",
          widget.className,
        )}
      >
        <div ref={content} className="flex flex-col gap-3 max-md:gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 id={`home-${widget.id}`} className="text-lg font-semibold">
              {widget.title}
            </h2>
            <div className="flex shrink-0 items-center gap-1 opacity-60 transition-opacity group-focus-within/widget:opacity-100 group-hover/widget:opacity-100 max-md:opacity-100">
              <IconAction
                action="moveUp"
                label={translate("crm.home.move_up", { title: widget.title })}
                data-testid={`home-up-${widget.id}`}
                disabled={!before}
                onClick={() => before && onDrop(widget.id, before)}
              />
              <IconAction
                action="moveDown"
                label={translate("crm.home.move_down", { title: widget.title })}
                data-testid={`home-down-${widget.id}`}
                disabled={!after}
                onClick={() => after && onDrop(widget.id, after)}
              />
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
                className="cursor-grab max-md:hidden"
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
        </div>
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
 * The widgets of the start page in a masonry. Each card is placed under the
 * highest point of the columns it covers, and the cards that end a column are
 * stretched so every column ends on the same line: no hole under a short card
 * (see placeMasonry). 4 / 3 / 2 / 1 columns from 1600 / 1280 / 768 px.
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
  const [frame, setFrame] = useState({ width: 0, columns: 1 });
  const [heights, setHeights] = useState<Partial<Record<WidgetId, number>>>({});
  useLayoutEffect(() => {
    const node = grid.current;
    if (!node) return;
    const measure = () => {
      const next = {
        width: node.clientWidth,
        columns: columnsFor(window.innerWidth),
      };
      setFrame((now) =>
        now.width === next.width && now.columns === next.columns ? now : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  const onHeight = useCallback((id: WidgetId, height: number) => {
    setHeights((now) => (now[id] === height ? now : { ...now, [id]: height }));
  }, []);

  const byId = new Map(widgets.map((widget) => [widget.id, widget]));
  const shown = layout.order.filter((id) => byId.has(id));
  const { columns } = frame;
  const columnWidth = Math.max(
    0,
    (frame.width - GAP * (columns - 1)) / columns,
  );
  const { placements, height } = placeMasonry(
    shown.map((id) => ({
      id,
      span: SPAN[layout.sizes[id]],
      height: heights[id] ?? 0,
    })),
    columns,
    GAP,
  );
  return (
    <div
      ref={grid}
      data-testid="home-widgets"
      data-columns={columns}
      style={{ position: "relative", height }}
    >
      {shown.map((id, index) => {
        const place = placements.get(id);
        const span = place?.span ?? 1;
        return (
          <WidgetFrame
            key={id}
            widget={byId.get(id)!}
            size={layout.sizes[id]}
            place={place}
            left={(place?.column ?? 0) * (columnWidth + GAP)}
            width={span * columnWidth + (span - 1) * GAP}
            columnWidth={columnWidth}
            before={shown[index - 1]}
            after={shown[index + 1]}
            onHeight={onHeight}
            onSize={(size) => onSize(id, size)}
            onDrop={onMove}
          />
        );
      })}
    </div>
  );
};
