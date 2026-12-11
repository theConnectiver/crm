import { ChevronDown, Inbox } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type ReactNode } from "react";
import type { MailAccount, Mailbox } from "../mailbox-switch/mailApi";
import { IconAction } from "../../misc/IconAction";
import { paneControlFocus } from "../paneFocus";
import { FolderTree } from "./FolderTree";
import { flattenFolders } from "./folderTree";

const STORAGE_KEY = "crm.mail.accountSections";
/** From this many mailboxes up, only the active one starts open. */
const FOLD_OTHERS_FROM = 3;

/** The sections the user opened (true) or folded (false) by hand, by account id. */
const readChoices = (): Record<string, boolean> => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => typeof v === "boolean"),
    );
  } catch {
    return {};
  }
};

const saveChoices = (choices: Record<string, boolean>) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(choices));
  } catch {
    // Storage is a convenience: without it the sections simply open again.
  }
};

/**
 * Every mailbox the user may open, each a collapsible section with its whole
 * folder tree, under a unified entry that merges all inboxes. The open or
 * folded state of a section is remembered in the browser.
 */
export const AccountsNav = ({
  accounts,
  folders,
  folderStates,
  activeAccountId,
  activeFolderId,
  unifiedActive,
  onUnified,
  onSelect,
  unifiedUnread,
  sectionActions,
  folderMenu,
  error,
}: {
  accounts: MailAccount[];
  /** Folders per account id; absent while loading. */
  folders: Record<string, Mailbox[] | undefined>;
  /** Per-account load failure and its retry; absent means no failure. */
  folderStates?: Record<string, { isError: boolean; retry: () => void }>;
  activeAccountId: string | null;
  activeFolderId: string | undefined;
  unifiedActive: boolean;
  onUnified: () => void;
  onSelect: (accountId: string, folderId: string) => void;
  unifiedUnread: number;
  sectionActions?: (accountId: string) => ReactNode;
  folderMenu?: (accountId: string, folder: Mailbox) => ReactNode;
  error: string | null;
}) => {
  const translate = useTranslate();
  const [choices, setChoices] = useState(readChoices);
  // A hand-made choice wins; otherwise the active mailbox is open, and so are
  // the others unless there are many of them.
  const isOpen = (id: string) =>
    choices[id] ??
    (accounts.length < FOLD_OTHERS_FROM || id === activeAccountId);
  const toggle = (id: string) =>
    setChoices((prev) => {
      const next = { ...prev, [id]: !isOpen(id) };
      saveChoices(next);
      return next;
    });
  return (
    <nav
      aria-label={translate("crm.mail.panes.navigation")}
      className="flex flex-col gap-1 p-3"
    >
      <button
        type="button"
        onClick={onUnified}
        aria-current={unifiedActive ? "true" : undefined}
        className={`flex min-h-10 items-center justify-between gap-2 rounded-[10px] px-2.5 text-left text-sm font-medium outline-none transition-colors duration-[var(--dur-fast)] hover:bg-sub aria-[current=true]:bg-brand-soft aria-[current=true]:text-brand-strong max-md:min-h-11 ${paneControlFocus}`}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Inbox aria-hidden="true" className="size-4 shrink-0" />
          <span
            className="truncate"
            title={translate("crm.mail.panes.unified")}
          >
            {translate("crm.mail.panes.unified")}
          </span>
        </span>
        {unifiedUnread > 0 ? (
          <strong className="text-xs tabular-nums">{unifiedUnread}</strong>
        ) : null}
      </button>
      {accounts.map((account) => {
        const boxes = folders[account.accountId];
        const open = isOpen(account.accountId);
        const unread =
          boxes?.find((b) => b.role === "inbox")?.unreadEmails ?? 0;
        return (
          <section key={account.accountId} className="flex flex-col gap-0.5">
            <div className="mt-2 flex items-center">
              <button
                type="button"
                aria-expanded={open}
                aria-label={translate(
                  open ? "crm.mail.panes.collapse" : "crm.mail.panes.expand",
                  { email: account.email },
                )}
                onClick={() => toggle(account.accountId)}
                className={`flex min-h-10 min-w-0 grow items-center gap-2 rounded-[10px] px-2 text-left outline-none hover:bg-sub max-md:min-h-11 ${paneControlFocus}`}
              >
                <ChevronDown
                  aria-hidden="true"
                  className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "" : "-rotate-90"}`}
                />
                <span
                  aria-hidden="true"
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand-strong uppercase"
                >
                  {account.email.charAt(0)}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-[13px] font-semibold"
                  title={account.email}
                >
                  {account.email}
                </span>
                {unread > 0 ? (
                  <strong className="rounded-full bg-brand-soft px-1.5 text-xs tabular-nums text-brand-strong">
                    {unread}
                  </strong>
                ) : null}
              </button>
              {sectionActions?.(account.accountId)}
            </div>
            {open && folderStates?.[account.accountId]?.isError ? (
              <div className="flex items-center justify-between gap-2 px-2.5 text-sm text-muted-foreground">
                <span>{translate("crm.mail.panes.unavailable")}</span>
                <IconAction
                  action="retry"
                  label={translate("crm.mail.panes.retry")}
                  onClick={folderStates[account.accountId].retry}
                />
              </div>
            ) : open && boxes?.length === 0 ? (
              <p className="px-2.5 text-sm text-muted-foreground">
                {translate("crm.mail.panes.no_folders")}
              </p>
            ) : open && boxes ? (
              <FolderTree
                folders={flattenFolders(boxes)}
                selectedId={
                  !unifiedActive && account.accountId === activeAccountId
                    ? activeFolderId
                    : undefined
                }
                onSelect={(id) => onSelect(account.accountId, id)}
                menu={(f) => folderMenu?.(account.accountId, f)}
              />
            ) : null}
          </section>
        );
      })}
      {error ? (
        <p role="alert" className="px-2.5 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </nav>
  );
};
