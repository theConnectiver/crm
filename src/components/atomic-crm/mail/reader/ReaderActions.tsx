import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { composeParam } from "../compose/composeParam";
import type { MessageAction } from "../mailbox-switch/mailApi";
import { paneControlFocus } from "../paneFocus";
import { NoteFromMail } from "./NoteFromMail";
import { TaskFromMail } from "./TaskFromMail";
import type { ReaderApi } from "./readerApi";

/**
 * Actions of the reading pane: reply, reply to all, forward, then the actions on
 * the open message (unread, archive, junk, delete). Each runs at once.
 */
export const ReaderActions = ({
  accountId,
  readerApi,
  openId,
  junkId,
  inTrash,
  disabled,
  onBack,
  onReply,
  onAct,
}: {
  /** The mailbox of the open message; the task action is drawn only with it. */
  accountId?: string;
  readerApi?: ReaderApi;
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
      className="flex flex-wrap items-center gap-1 border-b px-4 py-2.5"
    >
      <IconAction
        action="back"
        label={translate("crm.mail.back")}
        className={`@3xl:hidden ${paneControlFocus}`}
        onClick={onBack}
      />
      {openId ? (
        <>
          {(
            [
              ["reply", "crm.mail_compose.reply"],
              ["replyAll", "crm.mail_compose.reply_all"],
              ["forward", "crm.mail_compose.forward"],
            ] as const
          ).map(([mode, label]) => (
            <IconAction
              key={mode}
              action={mode}
              label={translate(label)}
              data-focus-key={`compose:${mode}`}
              className={paneControlFocus}
              onClick={() =>
                onReply(composeParam.reply(mode, openId), `compose:${mode}`)
              }
            />
          ))}
          {accountId ? (
            <TaskFromMail
              accountId={accountId}
              messageId={openId}
              api={readerApi}
            />
          ) : null}
          {accountId ? (
            <NoteFromMail
              accountId={accountId}
              messageId={openId}
              api={readerApi}
            />
          ) : null}
          <span className="flex-1" />
          <IconAction
            action="markUnread"
            label={translate("crm.mail.actions.mark_unread")}
            disabled={disabled}
            className={paneControlFocus}
            onClick={() => onAct("markUnread", false)}
          />
          <IconAction
            action="archive"
            label={translate("crm.mail.actions.archive")}
            disabled={disabled}
            className={paneControlFocus}
            onClick={() => onAct("archive", true)}
          />
          {junkId ? (
            <IconAction
              action="junk"
              label={translate("crm.mail.actions.junk")}
              disabled={disabled}
              className={paneControlFocus}
              onClick={() => onAct("move", true, junkId)}
            />
          ) : null}
          <IconAction
            action={inTrash ? "destroy" : "trash"}
            tone="danger"
            label={translate(
              inTrash
                ? "crm.mail.actions.delete_forever"
                : "crm.mail.actions.delete",
            )}
            disabled={disabled}
            className={paneControlFocus}
            onClick={() => onAct(inTrash ? "destroy" : "trash", true)}
          />
        </>
      ) : null}
    </div>
  );
};
