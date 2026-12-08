import { useQuery } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useLocaleState,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import {
  createAppointmentsApi,
  type AppointmentsApi,
} from "../../../calendar/editor/appointmentsApi";
import { appointmentPrefill } from "../../../calendar/editor/appointmentPrefill";
import { IconAction } from "../../../misc/IconAction";
import { createReaderApi, type ReaderApi } from "../readerApi";
import {
  createInvitationCardApi,
  type InvitationCardApi,
} from "./invitationApi";

const defaultReaderApi = createReaderApi();
const defaultAppointmentsApi = createAppointmentsApi();
const defaultInvitationApi = createInvitationCardApi();

/**
 * "Rendez-vous détecté": the appointment proposed by the text of the open mail
 * ("rdv mardi 14h au bureau"), prefilled from the thread. One icon adds it to
 * the Agenda (the notice offers "Annuler", which cancels the event again), one
 * icon dismisses the suggestion for this message (kept in `intake_log`, so it is
 * not proposed again). Nothing is created without a tap. A mail with no intent,
 * an invitation (the invitation card answers it) and a handled suggestion show
 * nothing.
 */
export const AppointmentSuggestionCard = ({
  accountId,
  messageId,
  readerApi = defaultReaderApi,
  appointmentsApi = defaultAppointmentsApi,
  invitationApi = defaultInvitationApi,
}: {
  accountId: string;
  messageId: string;
  readerApi?: Pick<
    ReaderApi,
    "getContent" | "getAppointments" | "setOutcome" | "clearOutcome"
  >;
  appointmentsApi?: Pick<AppointmentsApi, "create" | "cancel">;
  invitationApi?: Pick<InvitationCardApi, "get">;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [locale] = useLocaleState();
  const addUndoable = useAddUndoableMutation();
  const [hidden, setHidden] = useState(false);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);

  const suggestions = useQuery({
    queryKey: ["mail", accountId, "appointments", messageId],
    queryFn: () => readerApi.getAppointments(accountId, messageId),
    retry: false,
    // Fetched once per message: a refetch after the tap would hide the card
    // together with its "Ajouté" line.
    staleTime: Infinity,
    // Never restored from the persisted cache: the outcome (dismissed, added)
    // is decided on the server, and a restored entry with an infinite stale
    // time would skip the fetch after a reload and show a handled suggestion.
    meta: { persist: false },
  });
  // The same query as the reader and the task icon: the message is fetched once.
  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, false],
    queryFn: () =>
      readerApi.getContent(accountId, messageId, { showImages: false }),
    staleTime: Infinity,
  });
  // The same query as the invitation card: an invitation is answered there.
  const invitation = useQuery({
    queryKey: ["mail", accountId, "invitation", messageId],
    queryFn: () => invitationApi.get(accountId, messageId),
    retry: false,
  });

  const candidate = suggestions.data?.candidates[0];
  const message = content.data;
  if (
    hidden ||
    !candidate ||
    !message ||
    invitation.isPending ||
    invitation.data?.method === "REQUEST"
  ) {
    return null;
  }

  const prefill = appointmentPrefill(
    candidate,
    message,
    translate("crm.mail_reader.appointment_default_title"),
  );
  // The text is read in Europe/Paris: show the time as the sender wrote it.
  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(new Date(candidate.start));
  const who = prefill.participants.map((p) => p.name ?? p.email).join(", ");

  const run = async (work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const appointment = await appointmentsApi.create(accountId, prefill);
      // Best effort: the event exists even if its record is lost, and the
      // worst case is that the card shows again on the next opening.
      await readerApi
        .setOutcome(accountId, messageId, {
          action: "inserted",
          eventId: appointment.uid,
        })
        .catch(() => undefined);
      setAdded(true);
      addUndoable(({ isUndo }) => {
        if (!isUndo) return;
        void appointmentsApi
          .cancel(accountId, appointment.uid)
          .then(() => readerApi.clearOutcome(accountId, messageId))
          .then(() => setAdded(false))
          .catch(() =>
            notify("crm.mail_reader.appointment_error", { type: "error" }),
          );
      });
      notify("crm.mail_reader.appointment_added", { undoable: true });
    });

  const dismiss = () =>
    run(async () => {
      await readerApi.setOutcome(accountId, messageId, { action: "dismissed" });
      setHidden(true);
    });

  return (
    <section
      role="region"
      aria-label={translate("crm.mail_reader.appointment_card")}
      className="flex flex-col gap-1.5 rounded-md border bg-muted/40 p-3 text-sm"
    >
      <p className="text-xs font-medium text-muted-foreground">
        {translate("crm.mail_reader.appointment_card")}
      </p>
      <strong className="text-[15px] break-words">{prefill.title}</strong>
      <span>{when}</span>
      {prefill.location ? (
        <span className="break-words text-muted-foreground">
          {translate("crm.mail_reader.appointment_where", {
            where: prefill.location,
          })}
        </span>
      ) : null}
      {who ? (
        <span className="break-words text-muted-foreground">
          {translate("crm.mail_reader.appointment_with", { who })}
        </span>
      ) : null}
      {added ? (
        <p role="status" className="text-muted-foreground">
          {translate("crm.mail_reader.appointment_added_line")}
        </p>
      ) : (
        <div className="flex items-center gap-1.5">
          <IconAction
            action="createAppointment"
            label={translate("crm.mail_reader.appointment_add")}
            disabled={busy}
            onClick={() => void add()}
          />
          <IconAction
            action="dismissSuggestion"
            label={translate("crm.mail_reader.appointment_dismiss")}
            disabled={busy}
            onClick={() => void dismiss()}
          />
        </div>
      )}
      {failed ? (
        <p role="alert" className="text-destructive">
          {translate("crm.mail_reader.appointment_error")}
        </p>
      ) : null}
    </section>
  );
};
