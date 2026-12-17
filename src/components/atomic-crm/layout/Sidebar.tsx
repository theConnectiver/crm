import { ChevronDown, Keyboard, LogOut, User, Import } from "lucide-react";
import { useGetIdentity, useLogout, useTranslate } from "ra-core";
import { useId, useState } from "react";
import { Link, useLocation } from "react-router";
import { CosmoMark } from "./CosmoMark";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { useIsSuperAdmin } from "../admin/useIsSuperAdmin";
import { useCanRead } from "./useCanRead";
import { usePendingCount } from "../approvals/usePendingCount";
import { IMPORT_PATH, PROFILE_PATH } from "../root/paths";
import { ActionGlyph } from "../misc/IconAction";
import { IosInstallSheet } from "../pwa/InstallApp";
import { useInstallEntry } from "../pwa/useInstallEntry";
import { accountIdentity } from "./accountIdentity";
import { openShortcutsHelp } from "./shortcutsHelpEvent";
import {
  FOOTER_NAV_GROUP,
  MAIN_NAV_GROUPS,
  activeNavItem,
  visibleNavItems,
  type NavGroupId,
  type NavItem,
} from "./navModel";

/**
 * The fixed sidebar (232 px), desktop only: below 768 px the shell uses the
 * bottom tab bar and the account menu moves to the top bar.
 */
export const Sidebar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const isSuperAdmin = useIsSuperAdmin();
  const canRead = useCanRead();
  const { data: identity } = useGetIdentity();
  const account = accountIdentity(identity);
  const items = visibleNavItems(isSuperAdmin, canRead);
  const active = activeNavItem(pathname);
  const itemsOf = (group: NavGroupId) =>
    items.filter((entry) => entry.group === group);

  return (
    <aside
      className={cn(
        "hidden shrink-0 border-sidebar-border bg-linear-to-b from-sidebar to-sidebar/70 text-sidebar-foreground",
        "md:sticky md:top-0 md:flex md:h-dvh md:w-58 md:flex-col md:border-r",
      )}
    >
      <Link
        to="/"
        className="mx-2 mt-3 mb-1 flex shrink-0 items-center gap-3 rounded-lg px-2 py-2 text-foreground no-underline outline-0 hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-xl bg-linear-to-br from-brand to-brand-strong text-brand-foreground shadow-sm ring-1 ring-foreground/10"
        >
          <CosmoMark className="w-6" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-base font-semibold leading-tight tracking-tight">
            {translate("crm.shell.brand")}
          </span>
          {account.domain ? (
            <span className="truncate text-xs text-muted-foreground">
              {account.domain}
            </span>
          ) : null}
        </span>
      </Link>

      <nav
        aria-label={translate("crm.shell.navigation")}
        className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2"
      >
        {MAIN_NAV_GROUPS.map((group) => (
          <NavSection
            key={group}
            group={group}
            entries={itemsOf(group)}
            activeId={active?.id}
          />
        ))}
        <div className="mt-auto pt-2">
          <FooterGroup
            entries={itemsOf(FOOTER_NAV_GROUP)}
            activeId={active?.id}
          />
        </div>
      </nav>

      <div className="m-2 rounded-xl border border-sidebar-border bg-card p-1 shadow-xs">
        <AccountMenu
          name={account.name}
          email={account.email}
          avatar={identity?.avatar}
        />
      </div>
    </aside>
  );
};

const NavSection = ({
  group,
  entries,
  activeId,
}: {
  group: NavGroupId;
  entries: NavItem[];
  activeId?: string;
}) => {
  const translate = useTranslate();
  const headingId = useId();
  if (entries.length === 0) return null;
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      className="flex flex-col gap-0.5"
    >
      <p
        id={headingId}
        className="px-3 pt-5 pb-1.5 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
      >
        {translate(`crm.shell.groups.${group}`)}
      </p>
      {entries.map((entry) => (
        <SidebarLink
          key={entry.id}
          entry={entry}
          isActive={activeId === entry.id}
        />
      ))}
    </div>
  );
};

/**
 * The collapsible footer: settings and the server screens. Open by default
 * only when the open screen is one of its entries.
 */
const FooterGroup = ({
  entries,
  activeId,
}: {
  entries: NavItem[];
  activeId?: string;
}) => {
  const translate = useTranslate();
  const buttonId = useId();
  const [open, setOpen] = useState(() =>
    entries.some((entry) => entry.id === activeId),
  );
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <button
        type="button"
        id={buttonId}
        aria-expanded={open}
        aria-controls={`${buttonId}-panel`}
        onClick={() => setOpen((value) => !value)}
        className="mx-1 flex h-10 items-center gap-2 rounded-lg px-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground outline-0 hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 shrink-0 transition-transform",
            !open && "-rotate-90",
          )}
        />
        {translate(`crm.shell.groups.${FOOTER_NAV_GROUP}`)}
      </button>
      {open ? (
        <div
          id={`${buttonId}-panel`}
          role="group"
          aria-labelledby={buttonId}
          className="flex flex-col gap-0.5"
        >
          {entries.map((entry) => (
            <SidebarLink
              key={entry.id}
              entry={entry}
              isActive={activeId === entry.id}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
};

/** Count of actions waiting for a decision, next to the "À valider" entry. */
export const PendingBadge = () => {
  const translate = useTranslate();
  const count = usePendingCount();
  if (count === 0) return null;
  return (
    <span
      data-testid="pending-badge"
      aria-label={translate("crm.approvals.pending_count", {
        smart_count: count,
      })}
      className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-medium text-brand-foreground"
    >
      {count}
    </span>
  );
};

const SidebarLink = ({
  entry,
  isActive,
}: {
  entry: NavItem;
  isActive: boolean;
}) => {
  const translate = useTranslate();
  const Icon = entry.icon;
  return (
    <Link
      to={entry.to}
      aria-current={isActive ? "page" : undefined}
      data-nav-id={entry.id}
      className={cn(
        "relative flex h-10 shrink-0 outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring items-center gap-3 rounded-lg px-3 text-sm font-normal whitespace-nowrap text-muted-foreground no-underline hover:bg-sidebar-accent/60 hover:text-foreground",
        isActive &&
          "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground before:absolute before:inset-y-2.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand",
      )}
    >
      <Icon aria-hidden="true" className="size-[18px] shrink-0" />
      {translate(entry.labelKey)}
      {entry.id === "approvals" && <PendingBadge />}
    </Link>
  );
};

// 44 px rows below 768 px.
const ITEM_CLASS = "max-md:min-h-11";

export const AccountMenu = ({
  compact = false,
  name,
  email,
  avatar,
}: {
  compact?: boolean;
  name: string;
  email: string;
  avatar?: string;
}) => {
  const translate = useTranslate();
  const logout = useLogout();
  const install = useInstallEntry();
  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                aria-label={translate("crm.shell.account_menu")}
                className={cn(
                  "flex items-center gap-3 rounded-md text-left hover:bg-sidebar-accent outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  compact ? "size-11 justify-center" : "w-full px-2 py-2",
                )}
              />
            }
          >
            <Avatar>
              <AvatarImage src={avatar} role="presentation" />
              <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className={cn("flex min-w-0 flex-col", compact && "sr-only")}>
              {name && name !== email ? (
                <span className="truncate text-sm font-medium">{name}</span>
              ) : null}
              <span className="truncate text-xs text-muted-foreground">
                {email}
              </span>
            </span>
          </TooltipTrigger>
          <TooltipContent>{translate("crm.shell.account_menu")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side={compact ? "bottom" : "top"}
          align={compact ? "end" : "start"}
          className="w-56"
        >
          <DropdownMenuItem
            className={ITEM_CLASS}
            render={<Link to={PROFILE_PATH} className="flex gap-2" />}
          >
            <User />
            {translate("crm.shell.profile")}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={ITEM_CLASS}
            render={<Link to={IMPORT_PATH} className="flex gap-2" />}
          >
            <Import />
            {translate("crm.shell.import")}
          </DropdownMenuItem>
          {install.available && (
            <DropdownMenuItem
              onClick={install.run}
              className={cn(ITEM_CLASS, "cursor-pointer")}
            >
              <ActionGlyph action="download" />
              {translate("crm.install.title")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={openShortcutsHelp}
            className={cn(ITEM_CLASS, "cursor-pointer")}
          >
            <Keyboard />
            {translate("crm.shell.shortcuts.title")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => logout()}
            className={cn(ITEM_CLASS, "cursor-pointer")}
          >
            <LogOut />
            {translate("ra.auth.logout")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IosInstallSheet
        open={install.sheetOpen}
        onOpenChange={install.setSheetOpen}
      />
    </>
  );
};
