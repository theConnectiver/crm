import type { DragEvent } from "react";
import { mailDropProps } from "../calendar/views/mailDrop";
import { hasMailDrag, type MailDragPayload } from "../mail/dragPayload";

/**
 * Drop handlers for a deal card or a board column. Same as the Agenda drop
 * (`data-mail-over` marks the hover state), but the event stops here when it
 * carries a mail, so a card inside a column is the only target of its drop.
 * Any other drag (a card moved by the board) is left alone.
 */
export const dealMailDrop = (onMail: (payload: MailDragPayload) => void) => {
  const props = mailDropProps((payload) => onMail(payload));
  const stopping =
    (handler: (event: DragEvent<HTMLElement>) => void) =>
    (event: DragEvent<HTMLElement>) => {
      if (!hasMailDrag(event.dataTransfer)) return;
      event.stopPropagation();
      handler(event);
    };
  return {
    onDragEnter: stopping(props.onDragEnter),
    onDragOver: stopping(props.onDragOver),
    onDragLeave: props.onDragLeave,
    onDrop: stopping(props.onDrop),
  };
};
