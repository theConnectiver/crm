import { ArrowLeft, Forward, Reply, ReplyAll } from "lucide-react";
import { useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { composeParam } from "../compose/composeParam";
import type { MessageAction } from "../mailbox-switch/mailApi";
import { paneControlFocus } from "../paneFocus";

const small = `max-md:min-h-11 ${paneControlFocus}`;

/**
 * Actions of the reading pane: reply, reply to all, forward, then the actions on
 * the open message (unread, archive, junk, delete). Each runs at once.
 */
export const ReaderActions = ({
  openId,
  junkId,
  inTrash,
  disabled,
  onBack,
  onReply,
  onAct,
}: {
  openId: string | null;
  /** The junk folder of the mailbox, if it has one (and the open folder is not it). */
  junkId: string | null;
  /** In the Trash, delete is final. */
  inTrash: boolean;
  disabled: boolean;
  onBack: () => void;
  onReply: (value: string, key: string) => void;
  /** `leaves`: the message is no longer in the open folder afterwards. */
  onAct: (action: MessageAction, leaves: boolean, mailboxId?: string) => void;
}) => {
  const translate = useTranslate();
  return (
    <div
      role="group"
      aria-label={translate("crm.mail.detail_actions")}
      className="flex flex-wrap items-center gap-1.5 border-b px-4 py-2.5"
    >
      <Button
        type="button"
        variant="ghost"
        className={`@3xl:hidden ${small}`}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" />
        {translate("crm.mail.back")}
      </Button>
      {openId ? (
        <>
          {(
            [
              ["reply", "crm.mail_compose.reply", Reply],
              ["replyAll", "crm.mail_compose.reply_all", ReplyAll],
              ["forward", "crm.mail_compose.forward", Forward],
            ] as const
          ).map(([mode, label, Icon]) => (
            <Button
              key={mode}
              type="button"
              variant="outline"
              data-focus-key={`compose:${mode}`}
              className={small}
              onClick={() =>
                onReply(composeParam.reply(mode, openId), `compose:${mode}`)
              }
            >
              <Icon aria-hidden="true" />
              {translate(label)}
            </Button>
          ))}
          <span className="flex-1" />
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className={small}
            onClick={() => onAct("markUnread", false)}
          >
            {translate("crm.mail.actions.mark_unread")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={disabled}
            className={small}
            onClick={() => onAct("archive", true)}
          >
            {translate("crm.mail.actions.archive")}
          </Button>
          {junkId ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              className={small}
              onClick={() => onAct("move", true, junkId)}
            >
              {translate("crm.mail.actions.junk")}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="destructive"
            disabled={disabled}
            className={small}
            onClick={() => onAct(inTrash ? "destroy" : "trash", true)}
          >
            {translate(
              inTrash
                ? "crm.mail.actions.delete_forever"
                : "crm.mail.actions.delete",
            )}
          </Button>
        </>
      ) : null}
    </div>
  );
};
