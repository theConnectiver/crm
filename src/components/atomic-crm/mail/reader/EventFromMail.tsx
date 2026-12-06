import { useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { useRef, useState } from "react";
import { nextHourSlot } from "../../calendar/editor/mailEvent";
import {
  useEventFromMail,
  type MailEventApis,
} from "../../calendar/editor/useEventFromMail";
import { IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";

/**
 * One icon: an event from the open mail, the touch (and keyboard-free) way to
 * what a drag does. The detected appointment when the text has one, else a
 * one-hour event at the next whole hour. The notice offers "Annuler". No dialog.
 */
export const EventFromMail = ({
  accountId,
  messageId,
  apis,
}: {
  accountId: string;
  messageId: string;
  apis?: MailEventApis;
}) => {
  const translate = useTranslate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const create = useEventFromMail({
    zone,
    apis,
    // The "Rendez-vous détecté" card of this message re-reads its appointments.
    onChanged: () =>
      void queryClient.invalidateQueries({
        queryKey: ["mail", accountId, "appointments", messageId],
      }),
  });
  const run = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await create(
        { mailAccountId: accountId, messageId, eventAccountId: accountId },
        nextHourSlot(Date.now(), zone),
        true,
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  return (
    <IconAction
      action="createAppointment"
      label={translate("crm.calendar.mail_event.icon")}
      disabled={pending}
      className={paneControlFocus}
      onClick={() => void run()}
    />
  );
};
