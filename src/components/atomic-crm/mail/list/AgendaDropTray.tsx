import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslate } from "ra-core";
import { useEffect, useState } from "react";
import { DEFAULT_SLOT_HOUR } from "../../calendar/editor/mailEvent";
import {
  useEventFromMail,
  type MailEventApis,
} from "../../calendar/editor/useEventFromMail";
import { mailDropProps } from "../../calendar/views/mailDrop";
import {
  addDays,
  dayKey,
  fieldsIn,
  naiveMs,
  parseDayKey,
} from "../../calendar/views/zonedTime";
import { hasMailDrag } from "../dragPayload";

const DAYS = 7;

/**
 * While a mail is dragged, a bar with the next seven days appears at the bottom
 * of the screen; dropping the mail on a day creates an event there (the same
 * action as a drop on the Agenda, with "Annuler"). It makes the drag usable in
 * one window, where the Agenda is another screen. Nothing is shown otherwise.
 */
export const AgendaDropTray = ({ apis }: { apis?: MailEventApis }) => {
  const translate = useTranslate();
  const locale = useLocale() || "fr";
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const create = useEventFromMail({
    zone,
    apis,
    // The suggestion card of an open message re-reads its appointments.
    onChanged: () =>
      void queryClient.invalidateQueries({
        predicate: (query) =>
          query.queryKey[0] === "mail" && query.queryKey[2] === "appointments",
      }),
  });

  useEffect(() => {
    let timer: number | undefined;
    const start = (event: DragEvent) => {
      if (!hasMailDrag(event.dataTransfer)) return;
      // Not in the dragstart itself: Chromium cancels a drag whose source
      // changes the page synchronously.
      timer = window.setTimeout(() => setOpen(true), 0);
    };
    const end = () => {
      window.clearTimeout(timer);
      setOpen(false);
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);

  if (!open) return null;
  const today = dayKey(fieldsIn(Date.now(), zone));
  const text = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
      naiveMs(parseDayKey(day)),
    );
  return (
    <section
      role="region"
      aria-label={translate("crm.calendar.mail_event.tray")}
      className="fixed inset-x-0 bottom-0 z-50 border-t bg-background px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-lg"
    >
      <p className="px-1 pb-1.5 text-xs text-muted-foreground">
        {translate("crm.calendar.mail_event.tray_hint")}
      </p>
      <ul className="grid grid-cols-7 gap-1">
        {Array.from({ length: DAYS }, (_, i) => addDays(today, i)).map(
          (day) => (
            <li
              key={day}
              aria-label={translate("crm.calendar.mail_event.tray_day", {
                day: text(day, { dateStyle: "full" }),
              })}
              {...mailDropProps((payload) => {
                const message = payload.messages[0];
                if (!message) return;
                void create(
                  {
                    mailAccountId: payload.accountId,
                    messageId: message.id,
                    eventAccountId: payload.accountId,
                  },
                  { day, hour: DEFAULT_SLOT_HOUR },
                );
              })}
              className="flex min-h-11 min-w-0 flex-col items-center justify-center rounded-md text-xs data-[mail-over]:bg-act"
            >
              <span className="text-muted-foreground">
                {text(day, { weekday: "short" })}
              </span>
              <span className="text-[13px] font-semibold">
                {Number(day.slice(8))}
              </span>
            </li>
          ),
        )}
      </ul>
    </section>
  );
};
