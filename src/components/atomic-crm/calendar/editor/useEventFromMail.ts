import { useAddUndoableMutation, useNotify, useTranslate } from "ra-core";
import { createReaderApi, type ReaderApi } from "../../mail/reader/readerApi";
import { createAppointmentsApi, type AppointmentsApi } from "./appointmentsApi";
import { mailEventInput, type MailSlot } from "./mailEvent";

/** The two clients the action talks to (a test passes fakes). */
export type MailEventApis = {
  reader: Pick<
    ReaderApi,
    "getContent" | "getAppointments" | "setOutcome" | "clearOutcome"
  >;
  appointments: Pick<AppointmentsApi, "create" | "cancel">;
};

const defaultApis: MailEventApis = {
  reader: createReaderApi(),
  appointments: createAppointmentsApi(),
};

export type MailEventTarget = {
  /** Account the mail is read from (the drag payload's `accountId`). */
  mailAccountId: string;
  messageId: string;
  /** Account whose calendar receives the event. */
  eventAccountId: string;
};

/**
 * Creates an event from a mail: reads the message and its detected appointment,
 * builds the prefill, creates the event, and offers "Annuler" in the notice
 * (which cancels the event and, when the detected appointment was used, clears
 * its "inserted" outcome so the card proposes it again). `onChanged` runs after
 * the creation and after the undo. Errors give a French notice; nothing throws.
 */
export const useEventFromMail = ({
  zone,
  onChanged = () => undefined,
  apis = defaultApis,
}: {
  zone: string;
  onChanged?: () => void;
  apis?: MailEventApis;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const addUndoable = useAddUndoableMutation();
  return async (
    target: MailEventTarget,
    slot: MailSlot,
    anyDay = false,
  ): Promise<void> => {
    const { mailAccountId, messageId, eventAccountId } = target;
    try {
      const [content, suggestions] = await Promise.all([
        apis.reader.getContent(mailAccountId, messageId, { showImages: false }),
        apis.reader.getAppointments(mailAccountId, messageId),
      ]);
      const { input, detected } = mailEventInput({
        content,
        suggestions,
        slot,
        zone,
        anyDay,
        fallbackTitle: translate("crm.mail_reader.appointment_default_title"),
      });
      const appointment = await apis.appointments.create(eventAccountId, input);
      if (detected) {
        // Best effort, as in the suggestion card.
        await apis.reader
          .setOutcome(mailAccountId, messageId, {
            action: "inserted",
            eventId: appointment.uid,
          })
          .catch(() => undefined);
      }
      onChanged();
      addUndoable(({ isUndo }) => {
        if (!isUndo) return;
        void apis.appointments
          .cancel(eventAccountId, appointment.uid)
          .then(() =>
            detected
              ? apis.reader.clearOutcome(mailAccountId, messageId)
              : undefined,
          )
          .then(onChanged)
          .catch(() =>
            notify("crm.calendar.mail_event.error", { type: "error" }),
          );
      });
      notify("crm.calendar.mail_event.created", {
        undoable: true,
        messageArgs: { title: input.title },
      });
    } catch {
      notify("crm.calendar.mail_event.error", { type: "error" });
    }
  };
};
