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

import { useIsSuperAdmin } from "../admin/useIsSuperAdmin";
import { usePendingCount } from "../approvals/usePendingCount";
import { IMPORT_PATH, PROFILE_PATH } from "../root/paths";
import { ActionGlyph, IconAction } from "../misc/IconAction";
import { SIDEBAR_MIN, SIDEBAR_RAIL, useSidebarState } from "./useSidebarState";
import { useRef, type PointerEvent } from "react";
import { IosInstallSheet } from "../pwa/InstallApp";
import { useInstallEntry } from "../pwa/useInstallEntry";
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
  const state = useSidebarState();
  const { collapsed } = state;
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const next = (event: PointerEvent<HTMLDivElement>) =>
    (drag.current?.startWidth ?? state.width) +
    (event.clientX - (drag.current?.startX ?? event.clientX));

  return (
    <aside
      data-slot="sidebar"
      data-collapsed={collapsed ? "true" : "false"}
      style={{ width: collapsed ? SIDEBAR_RAIL : state.width }}
      className={cn(
        "hidden shrink-0 border-sidebar-border bg-linear-to-b from-sidebar to-sidebar/70 text-sidebar-foreground",
        "md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:border-r",
      )}
    >
      {collapsed ? null : (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={translate("crm.shell.resize_sidebar")}
          aria-valuemin={SIDEBAR_MIN}
          aria-valuemax={state.max}
          aria-valuenow={state.width}
          tabIndex={0}
          data-slot="sidebar-handle"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { startX: event.clientX, startWidth: state.width };
          }}
          onPointerMove={(event) => {
            if (drag.current) state.preview(next(event));
          }}
          onPointerUp={(event) => {
            if (!drag.current) return;
            state.commit(next(event));
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onDoubleClick={state.reset}
          onKeyDown={(event) => {
            const delta =
              event.key === "ArrowRight"
                ? 16
                : event.key === "ArrowLeft"
                  ? -16
                  : 0;
            if (!delta) return;
            event.preventDefault();
            state.commit(state.width + delta);
          }}
          className="group absolute inset-y-0 -right-1.5 z-20 w-3 cursor-col-resize touch-none outline-0"
        >
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 transition-colors group-hover:w-0.5 group-hover:bg-brand group-focus-visible:w-0.5 group-focus-visible:bg-ring group-active:w-0.5 group-active:bg-brand" />
        </div>
      )}
      <Link
        to="/"
        aria-label={collapsed ? translate("crm.shell.brand") : undefined}
        className={cn(
          "mx-2 mt-3 mb-1 flex shrink-0 items-center gap-3 rounded-lg px-2 py-2 text-foreground no-underline outline-0 hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          collapsed && "justify-center",
        )}
      >
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-xl bg-linear-to-br from-brand to-brand-strong text-brand-foreground shadow-sm ring-1 ring-foreground/10"
        >
          <CosmoMark className="w-6" />
        </span>
        <span className={cn("flex min-w-0 flex-col", collapsed && "hidden")}>
          <span className="text-[15px] font-semibold leading-tight tracking-tight">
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
        {NAV_GROUPS.map((group) => {
          const groupItems = items.filter((entry) => entry.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="flex flex-col gap-0.5">
              {collapsed ? (
                <div
                  aria-hidden="true"
                  className="mx-3 mt-3 mb-1 border-t border-sidebar-border"
                />
              ) : (
                <p className="px-3 pt-5 pb-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                  {translate(`crm.shell.groups.${group}`)}
                </p>
              )}
              {groupItems.map((entry) => (
                <SidebarLink
                  key={entry.id}
                  entry={entry}
                  isActive={active?.id === entry.id}
                  collapsed={collapsed}
                />
              ))}
            </div>
          );
        })}
      </nav>

      <div className="m-2 flex flex-col gap-1">
        <IconAction
          action={collapsed ? "expandSidebar" : "collapseSidebar"}
          label={translate(
            collapsed
              ? "crm.shell.expand_sidebar"
              : "crm.shell.collapse_sidebar",
          )}
          aria-expanded={!collapsed}
          onClick={state.toggle}
          className={collapsed ? "self-center" : "self-end"}
        />
        <div className="rounded-xl border border-sidebar-border bg-card p-1 shadow-xs">
          <AccountMenu
            rail={collapsed}
            name={account.name}
            email={account.email}
            avatar={identity?.avatar}
          />
        </div>
      </div>
    </aside>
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
  collapsed,
}: {
  entry: NavItem;
  isActive: boolean;
  collapsed: boolean;
}) => {
  const translate = useTranslate();
  const Icon = entry.icon;
  const label = translate(entry.labelKey);
  const link = (
    <Link
      to={entry.to}
      aria-label={collapsed ? label : undefined}
      aria-current={isActive ? "page" : undefined}
      data-nav-id={entry.id}
      className={cn(
        collapsed && "justify-center px-0",
        "relative flex h-10 shrink-0 outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring items-center gap-3 rounded-lg px-3 text-sm font-normal whitespace-nowrap text-muted-foreground no-underline hover:bg-sidebar-accent/60 hover:text-foreground",
        isActive &&
          "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-xs hover:bg-sidebar-accent hover:text-sidebar-accent-foreground before:absolute before:inset-y-2.5 before:left-0 before:w-0.5 before:rounded-full before:bg-brand",
      )}
    >
      <Icon aria-hidden="true" className="size-[18px] shrink-0" />
      {collapsed ? null : label}
      {entry.id === "approvals" && !collapsed && <PendingBadge />}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger render={link} />
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
};

// 44 px rows below 768 px.
const ITEM_CLASS = "max-md:min-h-11";

export const AccountMenu = ({
  compact: compactProp = false,
  rail = false,
  name,
  email,
  avatar,
}: {
  compact?: boolean;
  /** The icon-only sidebar: drawn compact, the menu opens beside it. */
  rail?: boolean;
  name: string;
  email: string;
  avatar?: string;
}) => {
  const compact = compactProp || rail;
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
          side={rail ? "right" : compact ? "bottom" : "top"}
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
