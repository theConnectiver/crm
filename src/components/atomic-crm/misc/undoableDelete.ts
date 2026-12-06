import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { useDataProvider, useTranslate } from "ra-core";
import type { Identifier } from "ra-core";
import { toast } from "sonner";
import { IconAction } from "./IconAction";

/** Default time the "Annuler" toast stays up before the DELETE is sent. */
export const UNDO_DELAY_MS = 6000;
/** Longer delay for heavier deletions (accounts, domains). */
export const UNDO_DELAY_LONG_MS = 10000;

export type UndoableDeleteOptions = {
  id: Identifier;
  /** Text shown in the toast, e.g. "Entreprise Acme supprimée". */
  message: string;
  /** Arbitrary async delete. Defaults to dataProvider.delete(resource, { id }). */
  run?: () => Promise<unknown>;
  /** ra-core resource, used when `run` is not given. */
  resource?: string;
  /** Toast and delay duration in ms (default 6 s). */
  delayMs?: number;
  /** Called when the user presses Annuler (the DELETE is never sent). */
  onUndo?: () => void;
};

type Pending = {
  toastId: string | number;
  timer: ReturnType<typeof setTimeout>;
  commit: () => void;
};

/** At most this many undo toasts stack; a further one commits the oldest. */
export const MAX_UNDO_TOASTS = 2;

/**
 * Delete with undo and no confirmation dialog: the row is hidden at once
 * (`isHidden(id)`), a toast offers "Annuler", and the DELETE is sent only when
 * the toast expires or the page is left. "Annuler" restores the row and sends
 * nothing; a failed DELETE restores the row and shows an error toast.
 */
export const useUndoableDelete = ({
  flushOnLeave = true,
}: {
  /**
   * Send the pending DELETEs when the host unmounts (default). A page that
   * navigates away on purpose passes false: the timer keeps running and the
   * DELETE is sent when the toast ends.
   */
  flushOnLeave?: boolean;
} = {}) => {
  const dataProvider = useDataProvider();
  const translate = useTranslate();
  const [hidden, setHidden] = useState<ReadonlySet<Identifier>>(new Set());
  const pending = useRef(new Map<Identifier, Pending>());

  const setVisible = useCallback((id: Identifier, visible: boolean) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (visible) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const undoableDelete = useCallback(
    ({
      id,
      message,
      run,
      resource,
      delayMs = UNDO_DELAY_MS,
      onUndo,
    }: UndoableDeleteOptions) => {
      if (pending.current.has(id)) return;
      const send = run ?? (() => dataProvider.delete(resource ?? "", { id }));
      setVisible(id, false);

      const finish = async () => {
        const entry = pending.current.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.current.delete(id);
        toast.dismiss(entry.toastId);
        try {
          await send();
        } catch {
          setVisible(id, true);
          toast.error(translate("crm.undo.failed"));
        }
      };

      const undo = () => {
        const entry = pending.current.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pending.current.delete(id);
        toast.dismiss(entry.toastId);
        setVisible(id, true);
        onUndo?.();
      };
      // A third toast commits the oldest one (its DELETE is sent now).
      while (pending.current.size >= MAX_UNDO_TOASTS) {
        const oldest = pending.current.values().next().value;
        if (!oldest) break;
        oldest.commit();
      }
      const toastId = toast(message, {
        duration: delayMs,
        position: "bottom-center",
        // Never a dialog; kept above the home indicator on phones.
        className: "pb-[env(safe-area-inset-bottom)]",
        style: { marginBottom: "env(safe-area-inset-bottom)" },
        action: createElement(IconAction, {
          action: "cancel",
          label: translate("crm.undo.action"),
          className: "min-h-11 min-w-11",
          onClick: undo,
        }),
      });
      pending.current.set(id, {
        toastId,
        timer: setTimeout(finish, delayMs),
        commit: finish,
      });
    },
    [dataProvider, setVisible, translate],
  );

  // Leaving the page flushes every pending DELETE.
  useEffect(() => {
    if (!flushOnLeave) return;
    const entries = pending.current;
    return () => {
      [...entries.values()].forEach((entry) => entry.commit());
    };
  }, [flushOnLeave]);

  const isHidden = useCallback((id: Identifier) => hidden.has(id), [hidden]);

  return { undoableDelete, isHidden };
};
