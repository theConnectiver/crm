import { useTranslate } from "ra-core";
import type { Ref } from "react";
import type { MessageAction } from "../mailbox-switch/mailApi";
import type { FolderNode } from "../folders/folderTree";

const buttonClass =
  "px-2 py-1 text-sm rounded hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent outline-none focus-visible:underline";

/**
 * Actions on the selected messages. Each one runs at once, with no
 * confirmation: read and unread, flag, move, archive, delete. In the Trash,
 * delete is final; elsewhere it moves to the Trash.
 */
export const MessageActions = ({
  count,
  folders,
  currentFolderId,
  disabled,
  onAction,
  toolbarRef,
}: {
  count: number;
  folders: FolderNode[];
  currentFolderId: string | undefined;
  disabled: boolean;
  onAction: (action: MessageAction, mailboxId?: string) => void;
  /** Receives focus after an action, since the pressed button is disabled meanwhile. */
  toolbarRef?: Ref<HTMLDivElement>;
}) => {
  const translate = useTranslate();
  const off = disabled || count === 0;
  const simple: [MessageAction, string][] = [
    ["markRead", "crm.mail.actions.mark_read"],
    ["markUnread", "crm.mail.actions.mark_unread"],
    ["flag", "crm.mail.actions.flag"],
    ["unflag", "crm.mail.actions.unflag"],
    ["archive", "crm.mail.actions.archive"],
  ];
  const inTrash =
    folders.find((f) => f.id === currentFolderId)?.role === "trash";
  return (
    <div
      role="toolbar"
      ref={toolbarRef}
      tabIndex={-1}
      aria-label={translate("crm.mail.actions.label")}
      className="flex flex-wrap items-center gap-1 px-3 py-2 border-b outline-none"
    >
      <span role="status" className="text-xs text-muted-foreground mr-2">
        {translate("crm.mail.actions.selected", { smart_count: count })}
      </span>
      {simple.map(([action, key]) => (
        <button
          key={action}
          type="button"
          disabled={off}
          className={buttonClass}
          onClick={() => onAction(action)}
        >
          {translate(key)}
        </button>
      ))}
      <select
        aria-label={translate("crm.mail.actions.move")}
        disabled={off}
        value=""
        className="bg-transparent text-sm px-1 py-1 disabled:opacity-50 outline-none focus-visible:underline"
        onChange={(event) =>
          event.target.value && onAction("move", event.target.value)
        }
      >
        <option value="">{translate("crm.mail.actions.move")}</option>
        {folders
          .filter((f) => f.id !== currentFolderId)
          .map((f) => (
            <option key={f.id} value={f.id}>
              {`${"— ".repeat(f.depth)}${f.name}`}
            </option>
          ))}
      </select>
      <button
        type="button"
        disabled={off}
        className={buttonClass}
        onClick={() => onAction(inTrash ? "destroy" : "trash")}
      >
        {translate(
          inTrash
            ? "crm.mail.actions.delete_forever"
            : "crm.mail.actions.delete",
        )}
      </button>
    </div>
  );
};
