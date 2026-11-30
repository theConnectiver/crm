import { useTranslate } from "ra-core";
import type { FolderNode } from "./folderTree";

/** Folders of one mailbox with their counters. A pick opens the folder at once. */
export const FolderTree = ({
  folders,
  selectedId,
  onSelect,
}: {
  folders: FolderNode[];
  selectedId: string | undefined;
  onSelect: (id: string) => void;
}) => {
  const translate = useTranslate();
  return (
    <nav aria-label={translate("crm.mail.folders.label")}>
      <ul>
        {folders.map((folder) => (
          <li key={folder.id}>
            <button
              type="button"
              onClick={() => onSelect(folder.id)}
              aria-current={folder.id === selectedId ? "true" : undefined}
              style={{ paddingLeft: `${1 + folder.depth}rem` }}
              className="relative w-full flex items-baseline justify-between gap-2 text-left pr-4 py-2 text-sm hover:bg-muted/50 aria-[current=true]:bg-muted aria-[current=true]:font-semibold outline-none before:absolute before:inset-y-0 before:left-0 before:w-1 focus-visible:before:bg-foreground focus-visible:underline"
            >
              <span
                className={folder.isSubscribed ? "" : "text-muted-foreground"}
              >
                {folder.name}
                {folder.isSubscribed ? null : (
                  <span className="sr-only">
                    {` (${translate("crm.mail.folders.not_subscribed")})`}
                  </span>
                )}
              </span>
              <span
                className="text-xs text-muted-foreground whitespace-nowrap"
                title={translate("crm.mail.folders.counters", {
                  unread: folder.unreadEmails,
                  total: folder.totalEmails,
                })}
              >
                <span className="sr-only">
                  {translate("crm.mail.folders.counters", {
                    unread: folder.unreadEmails,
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
          </li>
        ))}
      </ul>
    </nav>
  );
};
