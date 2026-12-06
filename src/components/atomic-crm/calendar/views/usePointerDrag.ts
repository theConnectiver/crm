import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  DRAG_THRESHOLD_PX,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  movedBeyond,
} from "./dragMath";

export type Point = { x: number; y: number };

export type PointerDragHandlers<Context> = {
  /** The gesture became a drag: a few pixels with a mouse, a long press with a finger. */
  onStart: (context: Context, origin: Point) => void;
  onMove: (context: Context, point: Point, origin: Point) => void;
  /** The pointer was released after a drag. */
  onDrop: (context: Context, point: Point, origin: Point) => void;
  /** The drag ended without a drop (the browser cancelled the pointer). */
  onCancel: (context: Context) => void;
};

/**
 * Value of the attribute `attribute` on the nearest element at a screen
 * point that carries it, e.g. `valueAt(x, y, "data-day-col")` is the day under
 * the pointer. Undefined when none does.
 */
export const valueAt = (
  x: number,
  y: number,
  attribute: string,
): string | undefined =>
  document
    .elementFromPoint(x, y)
    ?.closest(`[${attribute}]`)
    ?.getAttribute(attribute) ?? undefined;

/**
 * A pointer drag that never touches the HTML5 drag and drop (so it cannot be
 * mistaken for a mail drag): `begin` is called from `onPointerDown`. A mouse
 * starts the drag after DRAG_THRESHOLD_PX; a finger after LONG_PRESS_MS, and a
 * finger that moves before that is left to scroll the page. While a finger
 * drag runs the page does not scroll. `swallowClick` goes on `onClickCapture`:
 * it drops the click that ends a drag, so a drag never opens the event.
 */
export const usePointerDrag = <Context>(
  handlers: PointerDragHandlers<Context>,
) => {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const session = useRef<{ stop?: () => void }>({});
  const dragged = useRef(false);
  useEffect(() => {
    const own = session.current;
    return () => own.stop?.();
  }, []);

  const begin = useCallback(
    (event: ReactPointerEvent<HTMLElement>, context: Context) => {
      if (event.button !== 0 || !event.isPrimary) return;
      session.current.stop?.();
      const { pointerId } = event;
      const touch = event.pointerType !== "mouse";
      const origin: Point = { x: event.clientX, y: event.clientY };
      let active = false;
      let timer: number | undefined;
      const pointOf = (e: PointerEvent): Point => ({
        x: e.clientX,
        y: e.clientY,
      });

      function start() {
        active = true;
        dragged.current = true;
        latest.current.onStart(context, origin);
      }
      function blockScroll(e: TouchEvent) {
        if (active && e.cancelable) e.preventDefault();
      }
      function finish() {
        window.clearTimeout(timer);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("touchmove", blockScroll);
        session.current.stop = undefined;
        // The click that follows the release is dropped, then the flag goes.
        if (dragged.current)
          window.setTimeout(() => {
            dragged.current = false;
          }, 0);
      }
      function onMove(e: PointerEvent) {
        if (e.pointerId !== pointerId) return;
        const point = pointOf(e);
        if (!active) {
          if (touch) {
            // Moved before the press was long: the page scrolls instead.
            if (movedBeyond(origin, point, LONG_PRESS_SLOP_PX)) finish();
            return;
          }
          if (!movedBeyond(origin, point, DRAG_THRESHOLD_PX)) return;
          start();
        }
        latest.current.onMove(context, point, origin);
      }
      function onUp(e: PointerEvent) {
        if (e.pointerId !== pointerId) return;
        if (active) latest.current.onDrop(context, pointOf(e), origin);
        finish();
      }
      function onCancel(e: PointerEvent) {
        if (e.pointerId !== pointerId) return;
        if (active) latest.current.onCancel(context);
        finish();
      }

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      if (touch) {
        window.addEventListener("touchmove", blockScroll, { passive: false });
        timer = window.setTimeout(start, LONG_PRESS_MS);
      }
      session.current.stop = () => {
        if (active) latest.current.onCancel(context);
        finish();
      };
    },
    [],
  );

  const swallowClick = useCallback((event: ReactMouseEvent) => {
    if (!dragged.current) return;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  return { begin, swallowClick };
};
