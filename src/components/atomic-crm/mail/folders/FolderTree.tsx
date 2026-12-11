import { useTranslate } from "ra-core";
import type { ComponentProps, ReactNode } from "react";
import { folderIcon } from "./folderIcon";
import { folderLabel } from "./folderLabel";
import type { FolderNode } from "./folderTree";

const FolderGlyph = ({
  folder,
  ...rest
}: { folder: FolderNode } & ComponentProps<"svg">) => {
  const Icon = folderIcon(folder);
  return <Icon {...rest} />;
};

// Indent by depth with classes, never a style attribute (the page policy forbids those).
const INDENT = ["pl-2.5", "pl-6", "pl-9", "pl-12", "pl-16"];

/**
 * Folders of one mailbox with their counters. A pick opens the folder at once.
 * `menu` draws the per-folder menu next to each row.
 */
export const FolderTree = ({
  folders,
  selectedId,
  onSelect,
  menu,
}: {
  folders: FolderNode[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
  menu?: (folder: FolderNode) => ReactNode;
}) => {
  const translate = useTranslate();
  return (
    <ul className="flex flex-col gap-0.5">
      {folders.map((folder) => (
        <li key={folder.id} className="group flex items-center">
          <button
            type="button"
            onClick={() => onSelect(folder.id)}
            aria-current={folder.id === selectedId ? "true" : undefined}
            className={`flex min-h-10 min-w-0 grow ${INDENT[Math.min(folder.depth, INDENT.length - 1)]} items-center justify-between gap-2 rounded-[10px] pr-2.5 text-left text-sm outline-none transition-colors duration-[var(--dur-fast)] hover:bg-sub aria-[current=true]:bg-brand-soft aria-[current=true]:font-medium aria-[current=true]:text-brand-strong aria-[current=true]:[&_svg]:text-brand-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-md:min-h-11`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <FolderGlyph
                folder={folder}
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span
                className={`relative line-clamp-2 min-w-0 break-words ${folder.isSubscribed ? "" : "text-muted-foreground"}`}
                title={folderLabel(folder, translate, folders)}
              >
                {folderLabel(folder, translate, folders)}
                {folder.isSubscribed ? null : (
                  <span className="sr-only">
                    {` (${translate("crm.mail.folders.not_subscribed")})`}
                  </span>
                )}
              </span>
            </span>
            <span
              className={`relative w-16 shrink-0 text-right text-xs whitespace-nowrap tabular-nums ${folder.totalEmails === 0 ? "text-muted-foreground/50" : "text-muted-foreground"}`}
              title={translate("crm.mail.folders.counters", {
                smart_count: folder.unreadEmails,
                total: folder.totalEmails,
              })}
            >
              <span className="sr-only">
                {translate("crm.mail.folders.counters", {
                  smart_count: folder.unreadEmails,
                  total: folder.totalEmails,
                })}
              </span>
              <span aria-hidden="true">
                {folder.unreadEmails > 0 ? (
                  <strong className="text-foreground">
                    {folder.unreadEmails}
                  </strong>
                ) : null}
                {folder.unreadEmails > 0 ? " / " : ""}
                {folder.totalEmails}
              </span>
            </span>
          </button>
          {menu?.(folder)}
        </li>
      ))}
    </ul>
  );
};
