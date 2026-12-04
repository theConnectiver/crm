import { useCallback, useEffect, useRef, useState } from "react";
import { useDataProvider } from "ra-core";
import type { Identifier } from "ra-core";
import { toast } from "sonner";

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
};

type Pending = {
  toastId: string | number;
  timer: ReturnType<typeof setTimeout>;
  commit: () => void;
};

/**
 * Delete with undo and no confirmation dialog: the row is hidden at once
 * (`isHidden(id)`), a toast offers "Annuler", and the DELETE is sent only when
 * the toast expires or the page is left. "Annuler" restores the row and sends
 * nothing; a failed DELETE restores the row and shows an error toast.
 */
export const useUndoableDelete = () => {
  const dataProvider = useDataProvider();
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
    }: UndoableDeleteOptions) => {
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
          toast.error("La suppression a échoué");
        }
      };

      const toastId = toast(message, {
        duration: delayMs,
        action: {
          label: "Annuler",
          onClick: () => {
            const entry = pending.current.get(id);
            if (!entry) return;
            clearTimeout(entry.timer);
            pending.current.delete(id);
            setVisible(id, true);
          },
        },
      });
      pending.current.set(id, {
        toastId,
        timer: setTimeout(finish, delayMs),
        commit: finish,
      });
    },
    [dataProvider, setVisible],
  );

  // Leaving the page flushes every pending DELETE.
  useEffect(() => {
    const entries = pending.current;
    return () => {
      [...entries.values()].forEach((entry) => entry.commit());
    };
  }, []);

  const isHidden = useCallback((id: Identifier) => hidden.has(id), [hidden]);

  return { undoableDelete, isHidden };
};
