import { createElement, useCallback, useMemo, useRef, useState } from "react";
import { useTranslate } from "ra-core";
import { toast } from "sonner";
import { IconAction } from "../../misc/IconAction";
import {
  MAX_UNDO_TOASTS,
  UNDO_DELAY_MS,
  useUndoableDelete,
} from "../../misc/undoableDelete";
import type { MailMessage, MessageAction } from "../mailbox-switch/mailApi";

/** The actions that take a message out of its folder and offer "Annuler". */
export const MOVING_ACTIONS: ReadonlySet<MessageAction> = new Set([
  "archive",
  "trash",
  "move",
]);

/** Folder a message sits in now, so that "Annuler" can put it back. */
export const originsOf = (
  ids: string[],
  items: MailMessage[] | undefined,
  fallbackFolderId: string | undefined,
): Record<string, string> =>
  Object.fromEntries(
    ids.flatMap((id) => {
      const from =
        Object.keys(items?.find((m) => m.id === id)?.mailboxIds ?? {})[0] ??
        fallbackFolderId;
      return from ? [[id, from]] : [];
    }),
  );

const MESSAGE_KEY: Partial<Record<MessageAction, string>> = {
  archive: "crm.mail.undo.archived",
  trash: "crm.mail.undo.trashed",
  move: "crm.mail.undo.moved",
  destroy: "crm.mail.undo.destroyed",
};

/** Throws when the server reports messages it could not change. */
const assertNoFailure = (result: unknown) => {
  const failed = (result as { failed?: unknown[] } | undefined)?.failed;
  if (failed && failed.length > 0) throw new Error("mail action failed");
};

/**
 * Undo for the mail actions, with no confirmation dialog. Archive, delete and
 * move happen at once and a toast offers "Annuler", which moves the messages
 * back to the folder they came from. A permanent delete cannot be reversed, so
 * it is held back (messages hidden) until the toast expires.
 */
export const useMailUndo = ({
  moveBack,
  destroy,
}: {
  moveBack: (ids: string[], folderId: string) => Promise<unknown>;
  destroy: (ids: string[]) => Promise<unknown>;
}) => {
  const translate = useTranslate();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const [groups, setGroups] = useState<ReadonlyMap<string, string[]>>(
    new Map(),
  );

  const toasts = useRef<(string | number)[]>([]);

  const offerUndo = useCallback(
    (action: MessageAction, ids: string[], origins: Record<string, string>) => {
      const key = MESSAGE_KEY[action];
      if (!key || ids.length === 0) return;
      // Like undoableDelete, at most MAX_UNDO_TOASTS stack: the oldest goes.
      while (toasts.current.length >= MAX_UNDO_TOASTS)
        toast.dismiss(toasts.current.shift());
      const toastId = toast(translate(key, { smart_count: ids.length }), {
        duration: UNDO_DELAY_MS,
        position: "bottom-center",
        className: "pb-[env(safe-area-inset-bottom)]",
        style: { marginBottom: "env(safe-area-inset-bottom)" },
        action: createElement(IconAction, {
          action: "cancel",
          label: translate("crm.undo.action"),
          className: "min-h-11 min-w-11",
          onClick: () => {
            toast.dismiss(toastId);
            toasts.current = toasts.current.filter((t) => t !== toastId);
            const byFolder = new Map<string, string[]>();
            ids.forEach((id) => {
              const from = origins[id];
              if (from) byFolder.set(from, [...(byFolder.get(from) ?? []), id]);
            });
            byFolder.forEach(
              (group, folderId) =>
                void moveBack(group, folderId)
                  .then(assertNoFailure)
                  .catch(() => toast.error(translate("crm.mail.undo.failed"))),
            );
          },
        }),
      });
      toasts.current.push(toastId);
    },
    [moveBack, translate],
  );

  const offerDestroy = useCallback(
    (ids: string[]) => {
      const key = ids.join(",");
      setGroups((prev) => new Map(prev).set(key, ids));
      undoableDelete({
        id: key,
        message: translate(MESSAGE_KEY.destroy!, { smart_count: ids.length }),
        run: async () => {
          try {
            assertNoFailure(await destroy(ids));
          } finally {
            // Success or failure, the group is no longer held back; a failure
            // rethrows so undoableDelete shows the error toast.
            setGroups((prev) => {
              const next = new Map(prev);
              next.delete(key);
              return next;
            });
          }
        },
      });
    },
    [destroy, translate, undoableDelete],
  );

  const hiddenIds = useMemo(
    () =>
      new Set([...groups].flatMap(([key, ids]) => (isHidden(key) ? ids : []))),
    [groups, isHidden],
  );

  return { offerUndo, offerDestroy, hiddenIds };
};
