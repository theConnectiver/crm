import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { IconAction, IconMenuTrigger } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";
import { folderLabel } from "../folders/folderLabel";
import type { MailApi, Mailbox } from "../mailbox-switch/mailApi";
import type { FolderJob } from "./useFolderJob";

/** A dialog with one name field: the name of a new folder, or the new name of one. */
const NameDialog = ({
  title,
  initial,
  submitLabel,
  busy,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) => {
  const translate = useTranslate();
  const [name, setName] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed) onSubmit(trimmed);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <label className="grid gap-1.5 text-sm font-medium">
            {translate("crm.mail.folder_menu.name_label")}
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <DialogFooter>
            <IconAction
              action="cancel"
              variant="ghost"
              label={translate("crm.mail.folder_menu.cancel")}
              onClick={onClose}
            />
            <IconAction
              action="confirm"
              variant="default"
              type="submit"
              label={submitLabel}
              disabled={busy || name.trim() === ""}
            />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

/** The "+" of the Dossiers heading: creates a folder at the top level. */
export const NewFolderButton = ({
  api,
  accountId,
  run,
  busy,
}: {
  api: MailApi;
  accountId: string;
  run: FolderJob;
  busy: boolean;
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconAction
        action="newFolder"
        label={translate("crm.mail.folder_admin.new")}
        className={paneControlFocus}
        onClick={() => setOpen(true)}
      />
      {open ? (
        <NameDialog
          title={translate("crm.mail.folder_menu.new_title")}
          initial=""
          submitLabel={translate("crm.mail.folder_admin.create")}
          busy={busy}
          onClose={() => setOpen(false)}
          onSubmit={(name) => {
            setOpen(false);
            void run(async () => {
              await api.createFolder(accountId, { name, parentId: null });
            });
          }}
        />
      ) : null}
    </>
  );
};

/**
 * The menu of one folder: rename, subscribe or not, delete. Each action runs at
 * once, with no confirmation; a refusal is shown by the folder pane.
 */
export const FolderMenu = ({
  api,
  accountId,
  folder,
  run,
  busy,
  onDeleted,
}: {
  api: MailApi;
  accountId: string;
  folder: Mailbox;
  run: FolderJob;
  busy: boolean;
  onDeleted: (id: string) => void;
}) => {
  const translate = useTranslate();
  const [renaming, setRenaming] = useState(false);
  const label = folderLabel(folder, translate);
  return (
    <>
      <DropdownMenu>
        <IconMenuTrigger
          action="more"
          label={translate("crm.mail.folder_menu.actions", { name: label })}
          className={`shrink-0 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 md:aria-expanded:opacity-100 ${paneControlFocus}`}
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => setRenaming(true)}>
            {translate("crm.mail.folder_admin.rename_button")}
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem
            checked={folder.isSubscribed}
            disabled={busy}
            onCheckedChange={(checked) =>
              void run(() =>
                api.updateFolder(accountId, folder.id, {
                  isSubscribed: checked,
                }),
              )
            }
          >
            {translate("crm.mail.folder_admin.subscribed")}
          </DropdownMenuCheckboxItem>
          <DropdownMenuItem
            variant="destructive"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api.deleteFolder(accountId, folder.id);
                onDeleted(folder.id);
              })
            }
          >
            <span
              className="min-w-0 truncate"
              title={translate("crm.mail.folder_admin.delete", { name: label })}
            >
              {translate("crm.mail.folder_admin.delete", { name: label })}
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {renaming ? (
        <NameDialog
          title={translate("crm.mail.folder_admin.rename", { name: label })}
          initial={folder.name}
          submitLabel={translate("crm.mail.folder_admin.rename_button")}
          busy={busy}
          onClose={() => setRenaming(false)}
          onSubmit={(name) => {
            setRenaming(false);
            if (name !== folder.name)
              void run(() => api.updateFolder(accountId, folder.id, { name }));
          }}
        />
      ) : null}
    </>
  );
};
