import { useQuery } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useGetIdentity,
  useLocaleState,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";

import {
  ownAccountId,
  useMailAccounts,
} from "../../mail/mailbox-switch/useMailAccounts";
import {
  createInvitationCardApi,
  type InvitationAnswer,
  type InvitationCardApi,
} from "../../mail/reader/cards/invitationApi";
import { type ActionKey } from "../../misc/actionIcons";
import { IconAction } from "../../misc/IconAction";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { formatInvitationWhen } from "./appointmentFormat";
import { RecordCard } from "./RecordCard";

const defaultApi = createInvitationCardApi();

/** Undo window of an automatic insertion (U-R4). */
const INSERTION_UNDO_MS = 6000;
/** How long the notice that confirms an answer stays on screen. The reply is sent at once; there is no undo. */
const ANSWER_NOTICE_MS = 10000;

const ANSWERS: { status: InvitationAnswer; key: string; action: ActionKey }[] =
  [
    { status: "accepted", key: "accept", action: "acceptInvitation" },
    { status: "tentative", key: "maybe", action: "maybeInvitation" },
    { status: "declined", key: "decline", action: "declineInvitation" },
  ];

/**
 * An invitation (iMIP REQUEST) carried by a mail of the contact. When the
 * server already added the event on its own, the card says « Rendez-vous
 * ajouté » with one icon, « Annuler », that removes it again (6 s to undo).
 * Otherwise it offers Accepter, Peut-être and Refuser, the actions of the
 * mail reader's invitation card. Only the invitation items reach it.
 */
export const InvitationCard = ({
  item,
  api = defaultApi,
}: CardProps & { api?: InvitationCardApi }) =>
  item.kind === "invitation" ? (
    <InvitationCardView item={item} api={api} />
  ) : null;

const InvitationCardView = ({
  item,
  api,
}: {
  item: OtherItem;
  api: InvitationCardApi;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [locale = "fr"] = useLocaleState();
  const addUndoable = useAddUndoableMutation();
  const { data: identity } = useGetIdentity();
  const { accounts } = useMailAccounts();
  const accountId = ownAccountId(accounts, identity?.id);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [current, setCurrent] = useState<InvitationAnswer | null>(null);

  const query = useQuery({
    queryKey: ["mail", accountId, "invitation", item.id],
    queryFn: () => api.get(accountId as string, item.id),
    enabled: accountId !== null,
    retry: false,
  });
  const invitation = query.data;
  if (!accountId || !invitation || invitation.method !== "REQUEST") return null;
  if (removed) return null;

  const when = formatInvitationWhen(invitation, locale);
  const inserted = item.action === "inserted";
  const eventId = invitation.localCopy.eventId;

  const remove = () => {
    if (!eventId) return;
    setRemoved(true);
    // The event is removed when the notice closes; « Annuler » keeps it.
    addUndoable(({ isUndo }) => {
      if (isUndo) {
        setRemoved(false);
        return;
      }
      void api.removeEvent(accountId, eventId).catch(() => {
        setRemoved(false);
        notify("crm.mail_reader.invitation_error", { type: "error" });
      });
    });
    notify("crm.hub.cards.insertion_removed", {
      undoable: true,
      autoHideDuration: INSERTION_UNDO_MS,
    });
  };

  const answer = async (status: InvitationAnswer) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const done = await api.answer(accountId, item.id, status);
      setCurrent(status);
      notify(
        done.replied
          ? "crm.mail_reader.invitation_answered"
          : "crm.mail_reader.invitation_not_sent",
        { autoHideDuration: ANSWER_NOTICE_MS },
      );
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const summary = invitation.summary;
  return (
    <RecordCard
      label={translate(
        inserted
          ? "crm.hub.cards.inserted_label"
          : "crm.hub.cards.invitation_label",
        { title: summary, when },
      )}
    >
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        {inserted ? (
          <div className="text-xs font-medium text-muted-foreground">
            {translate("crm.hub.cards.inserted_title")}
          </div>
        ) : null}
        <div className="break-words font-medium">{summary}</div>
        <div className="break-words text-muted-foreground">{when}</div>
        {invitation.verified ? null : (
          <p role="status" className="text-destructive">
            {translate("crm.mail_reader.invitation_unverified")}
          </p>
        )}
        {failed ? (
          <p role="alert" className="text-destructive">
            {translate("crm.mail_reader.invitation_error")}
          </p>
        ) : null}
      </div>
      {inserted ? (
        eventId ? (
          <IconAction
            action="cancelAppointment"
            label={translate("crm.hub.cards.insertion_undo")}
            onClick={remove}
          />
        ) : null
      ) : (
        <div className="flex shrink-0 items-start">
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
        </div>
      )}
    </RecordCard>
  );
};
