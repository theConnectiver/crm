import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { toInstant } from "./dragMath";
import type { Segment } from "./layout";
import type { Occurrence } from "./recurrence";
import { usePointerDrag, valueAt, type Point } from "./usePointerDrag";

/** Attribute of a day cell of the month; its value is the day (`YYYY-MM-DD`). */
const MONTH_DAY = "data-month-day";

type Gesture = { segment: Segment; day: string };

/** The day under the pointer while an event is dragged, to highlight it. */
export type MonthPreview = { key: string; day: string };

/**
 * Move of the timed events of the month by dragging them to another day. The
 * event keeps its time of day (in `zone`) and its length. Without `movable`
 * and `onMove` nothing can be dragged. `onMove` is not called when the event
 * is dropped on its own day.
 */
export const useMonthDrag = ({
  zone,
  movable,
  onMove,
}: {
  zone: string;
  movable?: (occ: Occurrence) => boolean;
  onMove?: (occ: Occurrence, next: { startMs: number; endMs: number }) => void;
}) => {
  const [preview, setPreview] = useState<MonthPreview | null>(null);
  const last = useRef<MonthPreview | null>(null);
  const show = (next: MonthPreview | null) => {
    if (last.current?.day === next?.day && last.current?.key === next?.key)
      return;
    last.current = next;
    setPreview(next);
  };

  const { begin, swallowClick } = usePointerDrag<Gesture>({
    onStart: (gesture) =>
      show({ key: gesture.segment.occ.key, day: gesture.day }),
    onMove: (gesture, point: Point) =>
      show({
        key: gesture.segment.occ.key,
        day:
          valueAt(point.x, point.y, MONTH_DAY) ??
          last.current?.day ??
          gesture.day,
      }),
    onDrop: (gesture) => {
      const landed = last.current;
      show(null);
      if (!landed || landed.day === gesture.day) return;
      const { occ, startMin } = gesture.segment;
      const startMs = toInstant(landed.day, startMin, zone);
      onMove?.(occ, { startMs, endMs: startMs + (occ.endMs - occ.startMs) });
    },
    onCancel: () => show(null),
  });

  const canMove = (occ: Occurrence) =>
    movable !== undefined && onMove !== undefined && movable(occ);

  return {
    preview,
    canMove,
    /** Props of the element that carries the gesture (a chip, or a day cell on a phone). Empty when the event cannot move. */
    moveProps: (segment: Segment, day: string) =>
      canMove(segment.occ)
        ? {
            onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
              begin(event, { segment, day }),
            onClickCapture: swallowClick,
            onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
          }
        : {},
  };
};
