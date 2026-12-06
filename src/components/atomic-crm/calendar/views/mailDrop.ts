import type { DragEvent } from "react";
import {
  hasMailDrag,
  readMailDrag,
  type MailDragPayload,
} from "../../mail/dragPayload";

/** Hour (0 to 23) under a vertical offset in a day column of `hourPx` per hour. */
export const hourAtOffset = (y: number, hourPx: number): number =>
  Math.min(23, Math.max(0, Math.floor(y / hourPx)));

const accept = (event: DragEvent<HTMLElement>) => {
  if (!hasMailDrag(event.dataTransfer)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  event.currentTarget.dataset.mailOver = "";
};

/**
 * Drop handlers that turn an element into a mail drop target. Any other drag
 * (a file, a future event drag) is left alone. The hover state is the
 * `data-mail-over` attribute (style it with `data-[mail-over]:bg-act`), so a
 * map of 42 cells needs no state. `offset` is the pointer position inside the
 * element at the drop.
 */
export const mailDropProps = (
  onMail: (payload: MailDragPayload, offset: { x: number; y: number }) => void,
) => ({
  onDragEnter: accept,
  onDragOver: accept,
  onDragLeave: (event: DragEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    delete event.currentTarget.dataset.mailOver;
  },
  onDrop: (event: DragEvent<HTMLElement>) => {
    if (!hasMailDrag(event.dataTransfer)) return;
    event.preventDefault();
    delete event.currentTarget.dataset.mailOver;
    const payload = readMailDrag(event.dataTransfer);
    if (!payload) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onMail(payload, {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  },
});
