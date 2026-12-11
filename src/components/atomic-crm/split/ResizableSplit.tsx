import {
  useCallback,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslate } from "ra-core";

import { cn } from "@/lib/utils";

import { useElementWidth } from "./useElementWidth";
import { useResizableSize } from "./useResizableSize";

const MIN_DETAIL = 360;
const MAX_DETAIL = 1100;
const DEFAULT_DETAIL = 520;
const MIN_LIST = 360;
const KEY_STEP = 24;
/** Width taken by the handle (w-3) and its mx-1 margins. */
const HANDLE = 20;

/**
 * A list on the left and the selected record on the right, with a draggable
 * handle between them. The detail width is stored per screen under
 * `storageKey`; a double click on the handle restores the default. The handle
 * is an ARIA separator: focused, the arrow keys move it.
 */
export const ResizableSplit = ({
  storageKey,
  list,
  detail,
  defaultWidth = DEFAULT_DETAIL,
  className,
}: {
  storageKey: string;
  list: ReactNode;
  /** Nothing selected: the list takes the whole width. */
  detail: ReactNode | null;
  defaultWidth?: number;
  className?: string;
}) => {
  const translate = useTranslate();
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const { size, preview, commit, reset } = useResizableSize(storageKey, {
    min: MIN_DETAIL,
    max: MAX_DETAIL,
    initial: defaultWidth,
  });

  const containerWidth = useElementWidth(container);

  // The list keeps MIN_LIST px and the detail MIN_DETAIL px, whatever was
  // stored; the detail wins when the container is too narrow for both.
  const limit = Math.max(
    MIN_DETAIL,
    Math.min(
      MAX_DETAIL,
      containerWidth === null ? Infinity : containerWidth - MIN_LIST - HANDLE,
    ),
  );
  const widthNow = Math.min(size, limit);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: widthNow };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    preview(Math.min(d.startWidth + (d.startX - event.clientX), limit));
  };
  const endDrag = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      commit(Math.min(d.startWidth + (d.startX - event.clientX), limit));
    },
    [commit, limit],
  );
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta =
      event.key === "ArrowLeft"
        ? KEY_STEP
        : event.key === "ArrowRight"
          ? -KEY_STEP
          : 0;
    if (!delta) return;
    event.preventDefault();
    commit(Math.min(widthNow + delta, limit));
  };

  return (
    <div
      ref={container}
      data-slot="resizable-split"
      className={cn("flex min-w-0 items-stretch", className)}
    >
      <div data-slot="split-list" className="min-w-0 flex-1">
        {list}
      </div>
      {detail === null ? null : (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={translate("crm.split.resize")}
            aria-valuemin={MIN_DETAIL}
            aria-valuemax={limit === Infinity ? MAX_DETAIL : limit}
            aria-valuenow={widthNow}
            tabIndex={0}
            data-slot="split-handle"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onDoubleClick={reset}
            onKeyDown={onKeyDown}
            className="group relative mx-1 w-3 shrink-0 cursor-col-resize touch-none outline-0 select-none"
          >
            <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors group-hover:w-0.5 group-hover:bg-brand group-focus-visible:w-0.5 group-focus-visible:bg-ring group-active:w-0.5 group-active:bg-brand" />
          </div>
          <aside
            data-slot="split-detail"
            style={{ width: widthNow }}
            className="min-w-0 shrink-0 overflow-hidden"
          >
            {detail}
          </aside>
        </>
      )}
    </div>
  );
};
