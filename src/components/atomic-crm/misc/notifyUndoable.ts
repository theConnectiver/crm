import { createElement } from "react";
import { toast } from "sonner";
import { ActionGlyph } from "./IconAction";

export type NotifyUndoableOptions = {
  /** Text shown in the toast, e.g. "Entreprise Acme supprimée". */
  message: string;
  /** Visible label and accessible name of the undo action. */
  undoLabel: string;
  /** Time the toast stays up before sonner closes it, in ms. */
  delayMs: number;
  /** Called with the toast id when the user presses the undo action. */
  onUndo: (toastId: string | number) => void;
};

/**
 * The one toast of a reversible action. Sonner's own <section> is the single
 * polite live region and announces the message once; the card carries
 * role="status" so it is findable as a status, with aria-live="off" so that it
 * is not a second, nested live region that would announce the same text again. The caller owns the
 * timer and the actual rollback; pressing the button dismisses the toast and
 * hands control back to `onUndo`. The toast is not a dialog, stays above the
 * phone home indicator, and its button is a 44 px target reachable with the
 * keyboard.
 */
export const notifyUndoable = ({
  message,
  undoLabel,
  delayMs,
  onUndo,
}: NotifyUndoableOptions): string | number =>
  toast.custom(
    (id) =>
      createElement(
        "div",
        {
          role: "status",
          "aria-live": "off",
          className:
            "flex w-full min-w-0 items-center gap-3 rounded-[var(--radius)] border border-elevated-border bg-toast p-3 text-toast-foreground [box-shadow:var(--shadow-menu)]",
        },
        createElement(ActionGlyph, {
          action: "confirm",
          className: "size-4 shrink-0 text-brand",
        }),
        createElement(
          "p",
          { className: "min-w-0 flex-1 text-sm font-medium leading-snug" },
          message,
        ),
        createElement(
          "button",
          {
            type: "button",
            className:
              "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md bg-brand px-3 text-sm font-semibold text-brand-foreground transition-colors duration-(--dur-fast) hover:bg-brand-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none",
            onClick: () => {
              toast.dismiss(id);
              onUndo(id);
            },
          },
          undoLabel,
        ),
      ),
    {
      duration: delayMs,
      position: "bottom-center",
      className: "pb-[env(safe-area-inset-bottom)]",
      style: { marginBottom: "env(safe-area-inset-bottom)" },
    },
  );
