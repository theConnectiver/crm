import { useQuery } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useLocaleState,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import type { ActionKey } from "../../../misc/actionIcons";
import { IconAction } from "../../../misc/IconAction";
import {
  createInvitationCardApi,
  type InvitationAnswer,
  type InvitationCardApi,
} from "./invitationApi";

const defaultApi = createInvitationCardApi();

const ANSWERS: { status: InvitationAnswer; key: string; action: ActionKey }[] =
  [
    { status: "accepted", key: "accept", action: "acceptInvitation" },
    { status: "tentative", key: "maybe", action: "maybeInvitation" },
    { status: "declined", key: "decline", action: "declineInvitation" },
  ];
const KNOWN: string[] = ANSWERS.map((a) => a.status);

/**
 * The invitation (iMIP REQUEST) carried by the open mail: date, place,
 * organizer and three icons, Accepter, Peut-être, Refuser. A tap adds the event
 * to the Agenda and sends the REPLY; a second tap changes the answer. No
 * confirmation: the notice offers "Annuler" (removes the event, or restores the
 * previous answer). An unverified sender gets a warning; the tap stays the
 * user's own decision, nothing here acts by itself.
 */
export const InvitationCard = ({
  accountId,
  messageId,
  api = defaultApi,
}: {
  accountId: string;
  messageId: string;
  api?: InvitationCardApi;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [locale] = useLocaleState();
  const addUndoable = useAddUndoableMutation();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [current, setCurrent] = useState<InvitationAnswer | null>(null);
  const [failed, setFailed] = useState(false);
  const [notSent, setNotSent] = useState(false);

  const query = useQuery({
    queryKey: ["mail", accountId, "invitation", messageId],
    queryFn: () => api.get(accountId, messageId),
    retry: false,
  });
  const invitation = query.data;
  if (!invitation || invitation.method !== "REQUEST") return null;

  const when = new Intl.DateTimeFormat(locale, {
    dateStyle: "full",
    ...(invitation.allDay ? {} : { timeStyle: "short" }),
    timeZone: invitation.allDay ? "UTC" : (invitation.start.zone ?? undefined),
  }).format(new Date(invitation.start.utc));

  const answer = async (status: InvitationAnswer) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const done = await api.answer(accountId, messageId, status);
      setCurrent(status);
      setNotSent(!done.replied);
      const undoable =
        done.created || KNOWN.includes(done.previousStatus ?? "");
      if (undoable) {
        addUndoable(({ isUndo }) => {
          if (!isUndo) return;
          // The organizer was told "accepted": decline before removing.
          const revert = done.created
            ? (done.replied
                ? api.answer(accountId, messageId, "declined")
                : Promise.resolve()
              ).then(() => api.removeEvent(accountId, done.eventId))
            : api.answer(
                accountId,
                messageId,
                done.previousStatus as InvitationAnswer,
              );
          void revert
            .then(() =>
              setCurrent(
                done.created ? null : (done.previousStatus as InvitationAnswer),
              ),
            )
            .catch(() =>
              notify("crm.mail_reader.invitation_error", { type: "error" }),
            );
        });
      }
      notify("crm.mail_reader.invitation_answered", { undoable });
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const label = (status: InvitationAnswer) =>
    translate(`crm.calendar.${ANSWERS.find((a) => a.status === status)!.key}`);

  return (
    <section
      role="region"
      aria-label={translate("crm.mail_reader.invitation_card")}
      className="flex flex-col gap-1.5 rounded-md border bg-muted/40 p-3 text-sm"
    >
      <strong className="text-[15px]">{invitation.summary}</strong>
      <span>{when}</span>
      {invitation.location ? (
        <span className="text-muted-foreground">
          {translate("crm.mail_reader.invitation_where", {
            where: invitation.location,
          })}
        </span>
      ) : null}
      {invitation.organizer ? (
        <span className="text-muted-foreground">
          {translate("crm.mail_reader.invitation_from", {
            who: invitation.organizer.name ?? invitation.organizer.email,
          })}
        </span>
      ) : null}
      {invitation.verified ? null : (
        <p role="status" className="text-destructive">
          {translate("crm.mail_reader.invitation_unverified")}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {ANSWERS.map(({ status, key, action }) => (
          <IconAction
            key={status}
            action={action}
            label={translate(`crm.calendar.${key}`)}
            filled={current === status}
            aria-pressed={current === status}
            disabled={busy}
            onClick={() => void answer(status)}
          />
        ))}
        {current ? (
          <span className="text-muted-foreground">
            {translate("crm.mail_reader.invitation_current", {
              answer: label(current),
            })}
          </span>
        ) : null}
      </div>
      {notSent ? (
        <p role="status" className="text-muted-foreground">
          {translate("crm.mail_reader.invitation_not_sent")}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-destructive">
          {translate("crm.mail_reader.invitation_error")}
        </p>
      ) : null}
    </section>
  );
};
