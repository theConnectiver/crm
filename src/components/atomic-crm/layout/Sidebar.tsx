import { LogOut, User, Import } from "lucide-react";
import { useGetIdentity, useLogout, useTranslate } from "ra-core";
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

import { useIsSuperAdmin } from "../admin";
import { ImportPage } from "../misc/ImportPage";
import { ProfilePage } from "../settings/ProfilePage";
import { accountIdentity } from "./accountIdentity";
import {
  NAV_GROUPS,
  activeNavItem,
  visibleNavItems,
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
  const { data: identity } = useGetIdentity();
  const account = accountIdentity(identity);
  const items = visibleNavItems(isSuperAdmin);
  const active = activeNavItem(pathname);

  return (
    <aside
      className={cn(
        "hidden shrink-0 border-sidebar-border bg-sidebar text-sidebar-foreground",
        "md:sticky md:top-0 md:flex md:h-dvh md:w-58 md:flex-col md:border-r",
      )}
    >
      <Link
        to="/"
        className="flex shrink-0 items-center gap-3 px-4 py-4 text-foreground no-underline"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"
        >
          <CosmoMark className="w-6" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold leading-tight">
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
        className="flex min-w-0 flex-1 flex-col gap-1 overflow-y-auto px-2"
      >
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((entry) => entry.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-1">
              <p className="px-2 pt-4 pb-1 text-xs font-semibold text-muted-foreground">
                {translate(`crm.shell.groups.${group}`)}
              </p>
              {groupItems.map((entry) => (
                <SidebarLink
                  key={entry.id}
                  entry={entry}
                  isActive={active?.id === entry.id}
                />
              ))}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-sidebar-border p-2">
        <AccountMenu
          name={account.name}
          email={account.email}
          avatar={identity?.avatar}
        />
      </div>
    </aside>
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
        "flex h-10 shrink-0 outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring items-center gap-3 rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground no-underline hover:bg-sidebar-accent",
        isActive && "bg-sidebar-accent font-semibold",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {translate(entry.labelKey)}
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
  return (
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
          render={<Link to={ProfilePage.path} className="flex gap-2" />}
        >
          <User />
          {translate("crm.shell.profile")}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={ITEM_CLASS}
          render={<Link to={ImportPage.path} className="flex gap-2" />}
        >
          <Import />
          {translate("crm.shell.import")}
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
  );
};
