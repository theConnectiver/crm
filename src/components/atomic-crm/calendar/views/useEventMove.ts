import { createElement, useRef } from "react";
import { useTranslate } from "ra-core";
import { toast } from "sonner";
import { IconAction } from "../../misc/IconAction";
import { MAX_UNDO_TOASTS, UNDO_DELAY_MS } from "../../misc/undoableDelete";
import type { AppointmentsApi } from "../editor/appointmentsApi";
import { isoOf, timesOf } from "./dragMath";
import type { CalendarEvent, Occurrence } from "./recurrence";

type Times = Pick<CalendarEvent, "start" | "duration">;

/**
 * Saves a moved or resized event and offers "Annuler", with no dialog. The
 * list changes at once (`onChange`), the PATCH follows; a failure puts the old
 * times back and says so. "Annuler" puts them back and saves them again. Same
 * toast pattern as `useTaskCheck` and `useMailUndo`: at most MAX_UNDO_TOASTS
 * stay up, the oldest goes first.
 */
export const useEventMove = ({
  accountId,
  zone,
  api,
  onChange,
}: {
  accountId: string | null;
  zone: string;
  api: Pick<AppointmentsApi, "update">;
  /** Rewrites the times of one event of the loaded list (no refetch). */
  onChange: (eventId: string, times: Times) => void;
}) => {
  const translate = useTranslate();
  const toasts = useRef<(string | number)[]>([]);

  return async (
    occ: Occurrence,
    event: CalendarEvent,
    next: { startMs: number; endMs: number },
  ): Promise<void> => {
    const uid = event.uid;
    if (!accountId || !uid) return;
    const before: Times = { start: event.start, duration: event.duration };
    const after = timesOf(event, next.startMs, next.endMs, zone);
    onChange(event.id, after);
    try {
      await api.update(accountId, uid, {
        start: isoOf(next.startMs),
        end: isoOf(next.endMs),
      });
    } catch {
      onChange(event.id, before);
      toast.error(translate("crm.calendar.move.failed"));
      return;
    }
    while (toasts.current.length >= MAX_UNDO_TOASTS)
      toast.dismiss(toasts.current.shift());
    const toastId = toast(
      translate("crm.calendar.move.done", {
        title: occ.title || translate("crm.calendar.untitled"),
      }),
      {
        duration: UNDO_DELAY_MS,
        position: "bottom-center",
        // Never a dialog; kept above the home indicator on phones.
        className: "pb-[env(safe-area-inset-bottom)]",
        style: { marginBottom: "env(safe-area-inset-bottom)" },
        action: createElement(IconAction, {
          action: "cancel",
          label: translate("crm.undo.action"),
          className: "min-h-11 min-w-11",
          onClick: () => {
            toast.dismiss(toastId);
            toasts.current = toasts.current.filter((id) => id !== toastId);
            onChange(event.id, before);
            api
              .update(accountId, uid, {
                start: isoOf(occ.startMs),
                end: isoOf(occ.endMs),
              })
              .catch(() => {
                onChange(event.id, after);
                toast.error(translate("crm.calendar.move.undo_failed"));
              });
          },
        }),
      },
    );
    toasts.current.push(toastId);
  };
};
