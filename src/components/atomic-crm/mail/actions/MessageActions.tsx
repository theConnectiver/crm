import { useTranslate } from "ra-core";
import type { Ref } from "react";
import { IconAction, IconSelect } from "../../misc/IconAction";
import type { ActionKey } from "../../misc/actionIcons";
import type { MessageAction } from "../mailbox-switch/mailApi";
import type { FolderNode } from "../folders/folderTree";
import { folderLabel } from "../folders/folderLabel";
import { paneControlFocus } from "../paneFocus";

/**
 * Actions on the selected messages. Each one runs at once, with no
 * confirmation: read and unread, flag, move, archive, junk, delete. In the
 * Trash, delete is final; elsewhere it moves to the Trash. The bar always
 * shows the count; the buttons appear once something is selected.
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
  const simple: [MessageAction, ActionKey, string][] = [
    ["archive", "archive", "crm.mail.actions.archive"],
    ["markRead", "markRead", "crm.mail.actions.mark_read"],
    ["markUnread", "markUnread", "crm.mail.actions.mark_unread"],
    ["flag", "flag", "crm.mail.actions.flag"],
    ["unflag", "unflag", "crm.mail.actions.unflag"],
  ];
  const current = folders.find((f) => f.id === currentFolderId);
  const inTrash = current?.role === "trash";
  const junk = folders.find((f) => f.role === "junk");
  return (
    <div
      role="toolbar"
      ref={toolbarRef}
      tabIndex={-1}
      aria-label={translate("crm.mail.actions.label")}
      className={`flex flex-wrap items-center gap-1 border-b px-3 py-2 outline-none ${count > 0 ? "bg-sub" : ""}`}
    >
      <span role="status" className="px-1.5 text-xs font-semibold">
        {translate("crm.mail.actions.selected", { smart_count: count })}
      </span>
      {count > 0 ? (
        <>
          {simple.map(([action, icon, key]) => (
            <IconAction
              key={action}
              action={icon}
              label={translate(key)}
              disabled={disabled}
              className={paneControlFocus}
              onClick={() => onAction(action)}
            />
          ))}
          {junk && junk.id !== currentFolderId ? (
            <IconAction
              action="junk"
              label={translate("crm.mail.actions.junk")}
              disabled={disabled}
              className={paneControlFocus}
              onClick={() => onAction("move", junk.id)}
            />
          ) : null}
          <IconSelect
            action="move"
            label={translate("crm.mail.actions.move")}
            disabled={disabled}
            value=""
            onChange={(event) =>
              event.target.value && onAction("move", event.target.value)
            }
          >
            <option value="">{translate("crm.mail.actions.move")}</option>
            {folders
              .filter((f) => f.id !== currentFolderId)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {`${"— ".repeat(f.depth)}${folderLabel(f, translate, folders)}`}
                </option>
              ))}
          </IconSelect>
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
            onClick={() => onAction(inTrash ? "destroy" : "trash")}
          />
        </>
      ) : null}
    </div>
  );
};
