import { LogOut, User, Import } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
 * The fixed sidebar (232 px). Below 768 px it becomes a two-line bar: the brand
 * and the account menu, then the same entries in one scrolling row (snap, soft
 * fade on the side that has more, the open entry scrolled into view). Group
 * titles are hidden and touch targets grow to 44 px. One markup.
 */
export const Sidebar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const isSuperAdmin = useIsSuperAdmin();
  const { data: identity } = useGetIdentity();
  const account = accountIdentity(identity);
  const items = visibleNavItems(isSuperAdmin);
  const active = activeNavItem(pathname);
  const { ref, hasBefore, hasAfter } = useScrollEdges(active?.id);

  return (
    <aside
      className={cn(
        "flex shrink-0 border-sidebar-border bg-sidebar text-sidebar-foreground",
        "max-md:flex-wrap max-md:items-center max-md:border-b max-md:pt-[env(safe-area-inset-top)] max-md:pr-[max(1rem,env(safe-area-inset-right))] max-md:pl-[max(1rem,env(safe-area-inset-left))]",
        "md:sticky md:top-0 md:h-dvh md:w-58 md:flex-col md:border-r",
      )}
    >
      <Link
        to="/"
        className="flex shrink-0 items-center gap-3 px-4 py-4 text-foreground no-underline max-md:min-h-11 max-md:min-w-11 max-md:px-0 max-md:py-1"
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"
        >
          <CosmoMark className="w-6" />
        </span>
        <span className="flex min-w-0 flex-col max-md:sr-only">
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

      <div className="ml-auto md:hidden">
        <AccountMenu
          compact
          name={account.name}
          email={account.email}
          avatar={identity?.avatar}
        />
      </div>

      <nav
        ref={ref}
        aria-label={translate("crm.shell.navigation")}
        data-more-before={hasBefore || undefined}
        data-more-after={hasAfter || undefined}
        className={cn(
          "flex min-w-0 flex-1 gap-1 px-2 md:flex-col md:overflow-y-auto",
          "max-md:order-last max-md:-mx-4 max-md:basis-full max-md:snap-x max-md:items-center max-md:overflow-x-auto max-md:px-4 max-md:pb-2 max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden",
          "max-md:data-[more-after]:mask-r-from-[calc(100%-32px)] max-md:data-[more-before]:mask-l-from-[32px]",
        )}
      >
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((entry) => entry.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div
              key={group}
              className="flex gap-1 max-md:items-center md:flex-col"
            >
              <p className="px-2 pt-4 pb-1 text-xs font-semibold text-muted-foreground max-md:hidden">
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

      <div className="border-t border-sidebar-border p-2 max-md:hidden">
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
        "flex h-10 shrink-0 snap-start outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring items-center gap-3 rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground no-underline hover:bg-sidebar-accent max-md:h-11",
        isActive && "bg-sidebar-accent font-semibold",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {translate(entry.labelKey)}
    </Link>
  );
};

/** Whether the row has entries hidden on each side, and the open entry brought into view. */
const useScrollEdges = (activeId?: string) => {
  const ref = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ hasBefore: false, hasAfter: false });
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const measure = () =>
      setEdges({
        hasBefore: row.scrollLeft > 1,
        hasAfter: row.scrollLeft + row.clientWidth < row.scrollWidth - 1,
      });
    const open = row.querySelector<HTMLElement>("[aria-current=page]");
    if (open && row.scrollWidth > row.clientWidth) {
      row.scrollLeft =
        open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
    }
    measure();
    row.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      row.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [activeId]);
  return { ref, ...edges };
};

// 44 px rows below 768 px.
const ITEM_CLASS = "max-md:min-h-11";

const AccountMenu = ({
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
