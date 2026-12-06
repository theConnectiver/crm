import {
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createRange, minutesFromPixels } from "./dragMath";
import type { DragPreview } from "./useEventDrag";
import { usePointerDrag, type Point } from "./usePointerDrag";

/** An event of the grid: a press on it moves it (or does nothing), it never creates. */
const EVENT = "[data-event]";
/** Key of the ghost of the range being created. */
const NEW_KEY = "new";

type Gesture = { day: string; column: HTMLElement };

/** A range of one day, in minutes from midnight, 15 minute steps. */
export type CreatedRange = { day: string; startMin: number; endMin: number };

/**
 * Create by dragging over the empty part of a day column of the hour grid
 * (the same pointer gesture as the move: a few pixels with a mouse, a long press
 * with a finger). `onCreate` gets the range at the release. Without `onCreate`
 * nothing can be created.
 */
export const useRangeCreate = ({
  hourPx,
  onCreate,
}: {
  hourPx: number;
  onCreate?: (range: CreatedRange) => void;
}) => {
  const [preview, setPreview] = useState<DragPreview | null>(null);
  const last = useRef<DragPreview | null>(null);
  const show = (next: DragPreview | null) => {
    last.current = next;
    setPreview(next);
  };

  const previewOf = (
    gesture: Gesture,
    fromY: number,
    toY: number,
  ): DragPreview => {
    const top = gesture.column.getBoundingClientRect().top;
    return {
      key: NEW_KEY,
      day: gesture.day,
      ...createRange(
        minutesFromPixels(fromY - top, hourPx),
        minutesFromPixels(toY - top, hourPx),
      ),
    };
  };

  const { begin, swallowClick } = usePointerDrag<Gesture>({
    onStart: (gesture, origin) => show(previewOf(gesture, origin.y, origin.y)),
    onMove: (gesture, point: Point, origin: Point) =>
      show(previewOf(gesture, origin.y, point.y)),
    onDrop: () => {
      const landed = last.current;
      show(null);
      if (!landed) return;
      onCreate?.({
        day: landed.day,
        startMin: landed.startMin,
        endMin: landed.endMin,
      });
    },
    onCancel: () => show(null),
  });

  return {
    /** The range being dragged, drawn as a ghost until the pointer is released. */
    preview,
    canCreate: onCreate !== undefined,
    /** Props of a day column: a press on its empty part starts a range. Empty when nothing can be created. */
    createProps: (day: string) =>
      onCreate === undefined
        ? {}
        : {
            onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
              if ((event.target as Element).closest(EVENT)) return;
              begin(event, { day, column: event.currentTarget });
            },
            onClickCapture: swallowClick,
            onContextMenu: (event: ReactMouseEvent) => {
              if (!(event.target as Element).closest(EVENT))
                event.preventDefault();
            },
          },
  };
};
