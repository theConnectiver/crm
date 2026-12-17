import {
  DragDropContext,
  type DragStart,
  type DragUpdate,
  type DropResult,
  type ResponderProvided,
  useMouseSensor,
  useTouchSensor,
} from "@hello-pangea/dnd";
import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import {
  GRID_COLUMNS,
  reorderColumns,
  type ContactGridColumnKey,
} from "./contactGrid";

// The page CSP lets a <style> run only with the nonce of the response; the
// drag-and-drop library injects its own <style> elements and takes it here.
const cspNonce = () =>
  document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce || undefined;

const POINTER_SENSORS = [useMouseSensor, useTouchSensor];

/**
 * One drag-and-drop context for a list of grid columns (the table header or the
 * chooser). It works with a mouse, a finger (a short press lifts the item) and
 * the library's own keyboard handling. A drop reorders `keys` through `onReorder`.
 */
export const ColumnDragContext = ({
  keys,
  onReorder,
  children,
  keyboardDrag = true,
}: {
  keys: ContactGridColumnKey[];
  onReorder: (keys: ContactGridColumnKey[]) => void;
  children: ReactNode;
  /** False frees Space and the arrows: the header sorts on Space, the column menu reorders by keyboard. */
  keyboardDrag?: boolean;
}) => {
  const translate = useTranslate();

  // Screen reader announcements of the drag, in French.
  const announceFor = (
    messageKey: string,
    provided: ResponderProvided,
    from: number,
    to: number,
  ) => {
    const column = GRID_COLUMNS.find((c) => c.key === keys[from]);
    provided.announce(
      translate(messageKey, {
        column: column ? translate(column.labelKey) : "",
        position: to + 1,
      }),
    );
  };

  const onDragStart = ({ source }: DragStart, provided: ResponderProvided) =>
    announceFor(
      "crm.contact_grid.announce.start",
      provided,
      source.index,
      source.index,
    );

  const onDragUpdate = (
    { source, destination }: DragUpdate,
    provided: ResponderProvided,
  ) =>
    announceFor(
      "crm.contact_grid.announce.update",
      provided,
      source.index,
      (destination ?? source).index,
    );

  const onDragEnd = (
    { source, destination, reason }: DropResult,
    provided: ResponderProvided,
  ) => {
    if (reason === "CANCEL" || !destination) {
      announceFor(
        "crm.contact_grid.announce.cancel",
        provided,
        source.index,
        source.index,
      );
      return;
    }
    announceFor(
      "crm.contact_grid.announce.drop",
      provided,
      source.index,
      destination.index,
    );
    if (destination.index !== source.index) {
      onReorder(reorderColumns(keys, source.index, destination.index));
    }
  };

  return (
    <DragDropContext
      onDragStart={onDragStart}
      onDragUpdate={onDragUpdate}
      onDragEnd={onDragEnd}
      nonce={cspNonce()}
      sensors={keyboardDrag ? undefined : POINTER_SENSORS}
      dragHandleUsageInstructions={
        keyboardDrag ? translate("crm.contact_grid.drag_instructions") : ""
      }
    >
      {children}
    </DragDropContext>
  );
};
