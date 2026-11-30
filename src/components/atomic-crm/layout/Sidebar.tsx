import { LogOut, User, Import } from "lucide-react";
import { useGetIdentity, useLogout, useTranslate } from "ra-core";
import { Link, useLocation } from "react-router";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
 * The fixed sidebar (232 px). Below 760 px the same entries become one
 * horizontal scrolling row: group titles, brand name and footer are hidden and
 * touch targets grow to 44 px. One markup, no separate phone navigation.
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
        "flex shrink-0 border-sidebar-border bg-sidebar text-sidebar-foreground",
        "max-[759px]:items-center max-[759px]:gap-2 max-[759px]:overflow-x-auto max-[759px]:border-b max-[759px]:px-4",
        "min-[760px]:sticky min-[760px]:top-0 min-[760px]:h-screen min-[760px]:w-58 min-[760px]:flex-col min-[760px]:border-r",
      )}
    >
      <Link
        to="/"
        className="flex shrink-0 items-center gap-3 px-4 py-4 text-foreground no-underline max-[759px]:px-0 max-[759px]:py-2"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground"
        >
          {translate("crm.shell.brand").charAt(0)}
        </span>
        <span className="flex min-w-0 flex-col max-[759px]:sr-only">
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
        className="flex min-w-0 flex-1 gap-1 px-2 max-[759px]:items-center min-[760px]:flex-col min-[760px]:overflow-y-auto"
      >
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((entry) => entry.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div
              key={group}
              className="flex gap-1 max-[759px]:items-center min-[760px]:flex-col"
            >
              <p className="px-2 pt-4 pb-1 text-xs font-semibold text-muted-foreground max-[759px]:hidden">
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

      <div className="border-t border-sidebar-border p-2 max-[759px]:hidden">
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
      className={cn(
        "flex h-10 shrink-0 items-center gap-3 rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground no-underline hover:bg-sidebar-accent max-[759px]:h-11",
        isActive && "bg-sidebar-accent font-semibold",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {translate(entry.labelKey)}
    </Link>
  );
};

const AccountMenu = ({
  name,
  email,
  avatar,
}: {
  name: string;
  email: string;
  avatar?: string;
}) => {
  const translate = useTranslate();
  const logout = useLogout();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={translate("crm.shell.account_menu")}
        className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-sidebar-accent"
      >
        <Avatar>
          <AvatarImage src={avatar} role="presentation" />
          <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
        </Avatar>
        <span className="flex min-w-0 flex-col">
          {name && name !== email ? (
            <span className="truncate text-sm font-medium">{name}</span>
          ) : null}
          <span className="truncate text-xs text-muted-foreground">
            {email}
          </span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuItem
          render={<Link to={ProfilePage.path} className="flex gap-2" />}
        >
          <User />
          {translate("crm.shell.profile")}
        </DropdownMenuItem>
        <DropdownMenuItem
          render={<Link to={ImportPage.path} className="flex gap-2" />}
        >
          <Import />
          {translate("crm.shell.import")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => logout()} className="cursor-pointer">
          <LogOut />
          {translate("ra.auth.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
