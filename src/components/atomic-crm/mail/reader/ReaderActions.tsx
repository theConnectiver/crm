import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { composeParam } from "../compose/composeParam";
import type { MessageAction } from "../mailbox-switch/mailApi";
import { paneControlFocus } from "../paneFocus";
import type { ReaderApi } from "./readerApi";
import { BarSenderActions } from "./SenderActions";

// Never shrinks below its 44 px touch size, so the phone bar stays one line.
const BUTTON = `shrink-0 ${paneControlFocus}`;
// A thin rule between two groups; only drawn on a computer.
const SEPARATOR = "hidden h-5 w-px shrink-0 bg-border @3xl:block";

/**
 * Actions of the reading pane, one line of icons. Left to right: reply, reply
 * to all, forward; then unread, archive, junk; then delete. Each runs at once.
 * On a phone the line is fixed at the bottom, just above the tab bar, and the
 * icons are spread over the width; from the `@3xl` container width it is the
 * top bar of the pane and the three groups are drawn side by side with a rule
 * between them. The actions on the sender (contact, task, note) live in the
 * message header, not here.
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
  /** The mailbox of the open message (the sender icons read it). */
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
      className="sticky bottom-[var(--tab-bar-height,0px)] z-10 order-last flex items-center justify-between border-t bg-card/95 px-0.5 backdrop-blur @3xl:top-0 @3xl:bottom-auto @3xl:order-first @3xl:justify-start @3xl:gap-1 @3xl:border-t-0 @3xl:border-b @3xl:px-4 @3xl:py-2.5"
    >
      <IconAction
        action="back"
        label={translate("crm.mail.back")}
        className={`@3xl:hidden ${BUTTON}`}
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
              className={BUTTON}
              onClick={() =>
                onReply(composeParam.reply(mode, openId), `compose:${mode}`)
              }
            />
          ))}
          {accountId ? (
            <>
              <span aria-hidden="true" data-separator className={SEPARATOR} />
              <div className="hidden items-center gap-1 @3xl:flex">
                <BarSenderActions
                  accountId={accountId}
                  messageId={openId}
                  api={readerApi}
                />
              </div>
            </>
          ) : null}
          <span aria-hidden="true" data-separator className={SEPARATOR} />
          <IconAction
            action="markUnread"
            label={translate("crm.mail.actions.mark_unread")}
            disabled={disabled}
            className={BUTTON}
            onClick={() => onAct("markUnread", false)}
          />
          <IconAction
            action="archive"
            label={translate("crm.mail.actions.archive")}
            disabled={disabled}
            className={BUTTON}
            onClick={() => onAct("archive", true)}
          />
          {junkId ? (
            <IconAction
              action="junk"
              label={translate("crm.mail.actions.junk")}
              disabled={disabled}
              className={BUTTON}
              onClick={() => onAct("move", true, junkId)}
            />
          ) : null}
          <span aria-hidden="true" data-separator className={SEPARATOR} />
          <IconAction
            action={inTrash ? "destroy" : "trash"}
            tone="destructive"
            label={translate(
              inTrash
                ? "crm.mail.actions.delete_forever"
                : "crm.mail.actions.delete",
            )}
            disabled={disabled}
            className={`${BUTTON} text-muted-foreground`}
            onClick={() => onAct(inTrash ? "destroy" : "trash", true)}
          />
        </>
      ) : null}
    </div>
  );
};
