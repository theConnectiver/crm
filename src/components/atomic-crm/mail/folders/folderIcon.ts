import { FileText, Folder, Inbox, type LucideIcon } from "lucide-react";
import { ACTION_ICONS } from "../../misc/actionIcons";
import { roleOf } from "./folderLabel";
import type { FolderNode } from "./folderTree";

const ICONS: Record<string, LucideIcon> = {
  inbox: Inbox,
  drafts: FileText,
  sent: ACTION_ICONS.send,
  archive: ACTION_ICONS.archive,
  junk: ACTION_ICONS.junk,
  trash: ACTION_ICONS.trash,
};

/** The icon of a folder: by its role (system folders), a plain folder otherwise. */
export const folderIcon = (
  folder: Pick<FolderNode, "name" | "role" | "depth">,
) => {
  const role = roleOf(folder);
  return (role && ICONS[role]) || Folder;
};
