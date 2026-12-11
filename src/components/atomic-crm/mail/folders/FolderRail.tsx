import { Inbox } from "lucide-react";
import { useTranslate } from "ra-core";
import { paneControlFocus } from "../paneFocus";
import { folderIcon } from "./folderIcon";
import { folderLabel } from "./folderLabel";
import type { FolderNode } from "./folderTree";

const railButton = `relative flex size-10 items-center justify-center rounded-[10px] text-muted-foreground outline-none transition-colors duration-[var(--dur-fast)] hover:bg-sub aria-[current=true]:bg-brand-soft aria-[current=true]:text-brand-strong ${paneControlFocus}`;

/**
 * The folder pane folded to an icon rail: the merged inbox, then the system
 * folders of the open mailbox, each named by its tooltip and accessible name.
 * A dot marks unread mail.
 */
export const FolderRail = ({
  folders,
  selectedId,
  unifiedActive,
  unifiedUnread,
  onUnified,
  onSelect,
}: {
  folders: FolderNode[];
  selectedId: string | undefined;
  unifiedActive: boolean;
  unifiedUnread: number;
  onUnified: () => void;
  onSelect: (id: string) => void;
}) => {
  const translate = useTranslate();
  const unified = translate("crm.mail.panes.unified");
  return (
    <nav
      aria-label={translate("crm.mail.panes.navigation")}
      className="flex flex-col items-center gap-1 py-3"
    >
      <button
        type="button"
        title={unified}
        aria-label={unified}
        aria-current={unifiedActive ? "true" : undefined}
        onClick={onUnified}
        className={railButton}
      >
        <Inbox aria-hidden="true" className="size-4" />
        {unifiedUnread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-2 right-2 size-2 rounded-full bg-brand"
          />
        ) : null}
      </button>
      {folders
        .filter((f) => f.depth === 0 && f.role)
        .map((folder) => {
          const Icon = folderIcon(folder);
          const label = folderLabel(folder, translate, folders);
          return (
            <button
              key={folder.id}
              type="button"
              title={label}
              aria-label={label}
              aria-current={
                !unifiedActive && folder.id === selectedId ? "true" : undefined
              }
              onClick={() => onSelect(folder.id)}
              className={railButton}
            >
              <Icon aria-hidden="true" className="size-4" />
              {folder.unreadEmails > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 size-2 rounded-full bg-brand"
                />
              ) : null}
            </button>
          );
        })}
    </nav>
  );
};
