import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  minutesFromPixels,
  moveRange,
  resizeRange,
  snapMinutes,
  toInstant,
} from "./dragMath";
import type { Segment } from "./layout";
import type { Occurrence } from "./recurrence";
import { usePointerDrag, valueAt, type Point } from "./usePointerDrag";

/** Attribute of a day column of the grid; its value is the day (`YYYY-MM-DD`). The grid sets it as `data-day-col`. */
const DAY_COLUMN = "data-day-col";

type Gesture = { kind: "move" | "resize"; segment: Segment; day: string };

/** Where the dragged event would land, drawn as a ghost until the pointer is released. */
export type DragPreview = {
  key: string;
  day: string;
  startMin: number;
  endMin: number;
};

const lengthMin = (occ: Occurrence) => (occ.endMs - occ.startMs) / 60_000;

const previewOf = (
  gesture: Gesture,
  day: string,
  deltaMin: number,
): DragPreview => {
  const { occ, startMin } = gesture.segment;
  const range =
    gesture.kind === "resize"
      ? resizeRange({ startMin, endMin: startMin + lengthMin(occ) }, deltaMin)
      : moveRange({ startMin, durationMin: lengthMin(occ) }, deltaMin);
  return { key: occ.key, day, ...range };
};

/**
 * Move and resize of the timed events of a day grid. Without `movable` and
 * `onMove` nothing can be dragged. `onMove` gets the new instants; it is not
 * called when the event ends where it started.
 */
export const useEventDrag = ({
  hourPx,
  zone,
  movable,
  onMove,
}: {
  hourPx: number;
  zone: string;
  movable?: (occ: Occurrence) => boolean;
  onMove?: (occ: Occurrence, next: { startMs: number; endMs: number }) => void;
}) => {
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const last = useRef<DragPreview | null>(null);
  const show = (next: DragPreview | null) => {
    last.current = next;
    setPreview(next);
  };

  const { begin, swallowClick } = usePointerDrag<Gesture>({
    onStart: (gesture) => show(previewOf(gesture, gesture.day, 0)),
    onMove: (gesture, point: Point, origin: Point) => {
      const deltaMin = snapMinutes(
        minutesFromPixels(point.y - origin.y, hourPx),
      );
      const day =
        gesture.kind === "move"
          ? (valueAt(point.x, point.y, DAY_COLUMN) ??
            last.current?.day ??
            gesture.day)
          : gesture.day;
      show(previewOf(gesture, day, deltaMin));
    },
    onDrop: (gesture) => {
      const landed = last.current;
      show(null);
      if (!landed) return;
      const from = previewOf(gesture, gesture.day, 0);
      if (
        landed.day === from.day &&
        landed.startMin === from.startMin &&
        landed.endMin === from.endMin
      )
        return;
      const { occ } = gesture.segment;
      const startMs = toInstant(landed.day, landed.startMin, zone);
      const endMs =
        gesture.kind === "resize"
          ? toInstant(landed.day, landed.endMin, zone)
          : startMs + (occ.endMs - occ.startMs);
      onMove?.(occ, { startMs, endMs });
    },
    onCancel: () => show(null),
  });

  const canMove = (occ: Occurrence) =>
    movable !== undefined && onMove !== undefined && movable(occ);

  return {
    preview,
    canMove,
    /** Props of the event element: the whole event moves. Empty when it cannot. */
    moveProps: (segment: Segment, day: string) =>
      canMove(segment.occ)
        ? {
            onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
              begin(event, { kind: "move", segment, day }),
            onClickCapture: swallowClick,
            onContextMenu: (event: ReactMouseEvent) => event.preventDefault(),
          }
        : {},
    /** Props of the bottom-edge handle: the end of the event moves. */
    resizeProps: (segment: Segment, day: string) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        event.stopPropagation();
        begin(event, { kind: "resize", segment, day });
      },
    }),
  };
};
