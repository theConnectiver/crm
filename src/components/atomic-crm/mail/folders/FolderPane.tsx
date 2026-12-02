import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { MailboxSwitch } from "../mailbox-switch/MailboxSwitch";
import type { MailAccount } from "../mailbox-switch/mailApi";

const heading =
  "px-2.5 pt-3.5 pb-1 text-xs font-semibold text-muted-foreground";

/**
 * The left pane: the mailbox (a picker for the super-admin, the address for a
 * user), then the folders, each with its counters. Folder management is in a
 * menu per folder, never a standing form.
 */
export const FolderPane = ({
  accounts,
  accountId,
  onAccount,
  newFolder,
  error,
  toggle,
  foldersOpen,
  children,
}: {
  accounts: MailAccount[];
  accountId: string;
  onAccount: (accountId: string) => void;
  /** The "+" that creates a folder, drawn beside the Dossiers heading. */
  newFolder: ReactNode;
  error: string | null;
  /** The button that folds the folders below the width of three panes. */
  toggle: ReactNode;
  foldersOpen: boolean;
  /** The folder tree. */
  children: ReactNode;
}) => {
  const translate = useTranslate();
  const own = accounts.find((a) => a.accountId === accountId);
  return (
    <nav aria-label={translate("crm.mail.panes.navigation")}>
      <div className="flex flex-col gap-0.5 p-3">
        <span className={`${heading} pt-0`}>
          {translate("crm.mail.panes.boxes")}
        </span>
        {accounts.length > 1 ? (
          <MailboxSwitch
            accounts={accounts}
            value={accountId}
            onChange={onAccount}
          />
        ) : own ? (
          <p className="truncate px-2.5 py-2 text-[13px] font-semibold">
            {own.email}
          </p>
        ) : null}
      </div>
      {toggle}
      <div
        className={`${foldersOpen ? "" : "@max-4xl:hidden"} flex flex-col gap-0.5 px-3 pb-3 @max-4xl:max-h-56 @max-4xl:overflow-y-auto`}
      >
        <div className="flex items-center justify-between">
          <span className={heading}>{translate("crm.mail.panes.folders")}</span>
          {newFolder}
        </div>
        {children}
        {error ? (
          <p role="alert" className="px-2.5 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    </nav>
  );
};
