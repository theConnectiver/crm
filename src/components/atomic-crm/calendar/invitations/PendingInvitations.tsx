import { useTranslate } from "ra-core";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { ActionKey } from "../../misc/actionIcons";
import { IconAction } from "../../misc/IconAction";
import type { InvitationAnswer } from "./invitationsApi";
import type { PendingInvitation } from "./pendingInvitations";

const ANSWERS: { status: InvitationAnswer; key: string; action: ActionKey }[] =
  [
    { status: "accepted", key: "accept", action: "acceptInvitation" },
    { status: "tentative", key: "maybe", action: "maybeInvitation" },
    { status: "declined", key: "decline", action: "declineInvitation" },
  ];

/**
 * The invitations still waiting for an answer, with their count, each with
 * Accepter, Peut-être and Refuser. The title opens the event detail. An
 * answered invitation leaves the list (and the count) when the server has
 * stored the answer; a failure is said and the invitation stays.
 */
export const PendingInvitations = ({
  invitations,
  locale,
  zone,
  onAnswer,
  onOpen,
}: {
  invitations: PendingInvitation[];
  locale: string;
  zone: string;
  onAnswer: (eventId: string, status: InvitationAnswer) => Promise<void>;
  onOpen: (eventId: string) => void;
}) => {
  const translate = useTranslate();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const answer = async (eventId: string, status: InvitationAnswer) => {
    setBusy(eventId);
    setFailed(null);
    try {
      await onAnswer(eventId, status);
    } catch {
      setFailed(eventId);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-labelledby="calendar-invitations"
      className="flex flex-col gap-2.5 border-t border-border/60 pt-4"
    >
      <div className="flex items-center gap-2">
        <h2
          id="calendar-invitations"
          className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase"
        >
          {translate("crm.calendar.pending_invitations")}
        </h2>
        {invitations.length > 0 ? (
          <Badge variant="secondary">
            <span aria-hidden="true" className="tabular-nums">
              {invitations.length}
            </span>
            <span className="sr-only">
              {translate("crm.calendar.invitations_count", {
                smart_count: invitations.length,
              })}
            </span>
          </Badge>
        ) : null}
      </div>
      {invitations.length === 0 ? (
        <p className="rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">
          {translate("crm.calendar.no_invitations")}
        </p>
      ) : (
        <ul className="flex flex-col">
          {invitations.map((invitation) => (
            <li
              key={invitation.eventId}
              className="flex flex-col gap-1.5 border-b border-border/60 pb-2.5 pt-2.5 first:pt-0 last:border-b-0"
            >
              <button
                type="button"
                aria-label={translate("crm.calendar.open_invitation", {
                  title: invitation.title || translate("crm.calendar.untitled"),
                })}
                className="w-fit max-w-full text-left text-[13px] font-semibold break-words underline-offset-2 outline-0 hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:flex max-md:min-h-11 max-md:items-center"
                onClick={() => onOpen(invitation.eventId)}
              >
                {invitation.title || translate("crm.calendar.untitled")}
              </button>
              <span className="text-xs text-muted-foreground">
                {new Intl.DateTimeFormat(locale, {
                  timeZone: zone,
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(invitation.startMs)}
              </span>
              {invitation.from ? (
                <span className="text-xs text-muted-foreground">
                  {translate("crm.calendar.invitation_from", {
                    from: invitation.from,
                  })}
                </span>
              ) : null}
              <div className="flex flex-wrap gap-1.5">
                {ANSWERS.map(({ status, key, action }) => (
                  <IconAction
                    key={status}
                    action={action}
                    label={translate(`crm.calendar.${key}`)}
                    disabled={busy === invitation.eventId}
                    onClick={() => void answer(invitation.eventId, status)}
                  />
                ))}
              </div>
              {failed === invitation.eventId ? (
                <p role="alert" className="text-xs text-destructive">
                  {translate("crm.calendar.answer_failed")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
