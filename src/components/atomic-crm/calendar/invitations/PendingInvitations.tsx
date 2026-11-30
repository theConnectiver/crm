import { useTranslate } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { InvitationAnswer } from "./invitationsApi";
import type { PendingInvitation } from "./pendingInvitations";

const ANSWERS: { status: InvitationAnswer; key: string; primary?: boolean }[] =
  [
    { status: "accepted", key: "accept", primary: true },
    { status: "tentative", key: "maybe" },
    { status: "declined", key: "decline" },
  ];

/**
 * The invitations still waiting for an answer, each with Accepter, Peut-être
 * and Refuser. An answered invitation leaves the list when the server has
 * stored the answer; a failure is said and the invitation stays.
 */
export const PendingInvitations = ({
  invitations,
  locale,
  zone,
  onAnswer,
}: {
  invitations: PendingInvitation[];
  locale: string;
  zone: string;
  onAnswer: (eventId: string, status: InvitationAnswer) => Promise<void>;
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
      className="flex flex-col gap-2.5 border-t pt-4"
    >
      <h2 id="calendar-invitations" className="text-xs font-semibold">
        {translate("crm.calendar.pending_invitations")}
      </h2>
      {invitations.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {translate("crm.calendar.no_invitations")}
        </p>
      ) : (
        <ul className="flex flex-col">
          {invitations.map((invitation) => (
            <li
              key={invitation.eventId}
              className="flex flex-col gap-1.5 border-b pb-2.5 pt-2.5 first:pt-0"
            >
              <strong className="text-[13px]">
                {invitation.title || translate("crm.calendar.untitled")}
              </strong>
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
                {ANSWERS.map(({ status, key, primary }) => (
                  <Button
                    key={status}
                    type="button"
                    size="sm"
                    variant={primary ? "default" : "outline"}
                    disabled={busy === invitation.eventId}
                    className="px-2 max-[759px]:h-11"
                    onClick={() => void answer(invitation.eventId, status)}
                  >
                    {translate(`crm.calendar.${key}`)}
                  </Button>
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
