import { useTranslate } from "ra-core";
import type { Ref } from "react";
import { Button } from "@/components/ui/button";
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
  const simple: [MessageAction, string][] = [
    ["archive", "crm.mail.actions.archive"],
    ["markRead", "crm.mail.actions.mark_read"],
    ["markUnread", "crm.mail.actions.mark_unread"],
    ["flag", "crm.mail.actions.flag"],
    ["unflag", "crm.mail.actions.unflag"],
  ];
  const current = folders.find((f) => f.id === currentFolderId);
  const inTrash = current?.role === "trash";
  const junk = folders.find((f) => f.role === "junk");
  const button = "min-h-8 px-2.5 text-xs max-md:min-h-11";
  return (
    <div
      role="toolbar"
      ref={toolbarRef}
      tabIndex={-1}
      aria-label={translate("crm.mail.actions.label")}
      className={`flex flex-wrap items-center gap-1.5 border-b px-3 py-2 outline-none ${count > 0 ? "bg-sub" : ""}`}
    >
      <span role="status" className="px-1.5 text-xs font-semibold">
        {translate("crm.mail.actions.selected", { smart_count: count })}
      </span>
      {count > 0 ? (
        <>
          {simple.map(([action, key]) => (
            <Button
              key={action}
              type="button"
              variant="outline"
              disabled={disabled}
              className={`${button} ${paneControlFocus}`}
              onClick={() => onAction(action)}
            >
              {translate(key)}
            </Button>
          ))}
          {junk && junk.id !== currentFolderId ? (
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              className={`${button} ${paneControlFocus}`}
              onClick={() => onAction("move", junk.id)}
            >
              {translate("crm.mail.actions.junk")}
            </Button>
          ) : null}
          <select
            aria-label={translate("crm.mail.actions.move")}
            disabled={disabled}
            value=""
            className="min-h-8 max-w-full min-w-0 rounded-md border bg-background px-2 text-xs outline-none focus-visible:underline disabled:opacity-50 max-md:min-h-11 max-md:basis-full"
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
          </select>
          <Button
            type="button"
            variant="destructive"
            disabled={disabled}
            className={`${button} ${paneControlFocus}`}
            onClick={() => onAction(inTrash ? "destroy" : "trash")}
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
