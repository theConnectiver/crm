import { useTranslate } from "ra-core";
import { useState } from "react";
import { Link, useLocation } from "react-router";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { useIsSuperAdmin } from "../admin/useIsSuperAdmin";
import { useCanRead } from "./useCanRead";
import {
  MORE_TAB_ICON,
  NAV_GROUPS,
  TAB_ITEMS,
  activeNavItem,
  visibleNavItems,
} from "./navModel";
import { PendingBadge } from "./Sidebar";

const TAB_CLASS =
  "flex h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-md text-xs font-medium text-muted-foreground no-underline outline-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:text-foreground aria-[current=page]:font-semibold";

/**
 * The phone navigation: a 56 px bar fixed to the bottom with Cockpit, Mail,
 * Contacts, Deals and Plus. Plus opens a sheet with every destination, grouped
 * as in the sidebar, so each one is two taps away. The tab that holds the open
 * screen is marked, Plus included when the screen has no tab of its own.
 */
export const MobileTabBar = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const isSuperAdmin = useIsSuperAdmin();
  const canRead = useCanRead();
  const [open, setOpen] = useState(false);
  const active = activeNavItem(pathname);
  const items = visibleNavItems(isSuperAdmin, canRead);
  const inMore = !!active && !TAB_ITEMS.some((tab) => tab.owns(active));
  const MoreIcon = MORE_TAB_ICON;

  return (
    <>
      <nav
        aria-label={translate("crm.shell.navigation")}
        className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] items-start border-t border-sidebar-border bg-sidebar pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-sidebar-foreground"
      >
        {TAB_ITEMS.map(({ id, labelKey, to, icon: Icon, owns }) => (
          <Link
            key={id}
            to={to}
            data-tab-id={id}
            aria-current={active && owns(active) ? "page" : undefined}
            className={TAB_CLASS}
          >
            <Icon aria-hidden="true" className="size-5" />
            {translate(labelKey)}
          </Link>
        ))}
        <button
          type="button"
          data-tab-id="more"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-current={inMore ? "page" : undefined}
          onClick={() => setOpen(true)}
          className={TAB_CLASS}
        >
          <MoreIcon aria-hidden="true" className="size-5" />
          {translate("crm.shell.more")}
        </button>
      </nav>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-xl pb-[env(safe-area-inset-bottom)]"
        >
          <SheetTitle className="sr-only">
            {translate("crm.shell.all_destinations")}
          </SheetTitle>
          <SheetDescription className="sr-only">
            {translate("crm.shell.navigation")}
          </SheetDescription>
          {NAV_GROUPS.map((group) => {
            const groupItems = items.filter((entry) => entry.group === group);
            if (groupItems.length === 0) return null;
            return (
              <section key={group} className="px-2 pb-1">
                <p className="px-3 pt-3 pb-1 text-xs font-semibold text-muted-foreground">
                  {translate(`crm.shell.groups.${group}`)}
                </p>
                {groupItems.map((entry) => {
                  const Icon = entry.icon;
                  const isActive = active?.id === entry.id;
                  return (
                    <Link
                      key={entry.id}
                      to={entry.to}
                      data-nav-id={entry.id}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium text-foreground no-underline outline-0 hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                        isActive && "bg-accent font-semibold",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      {translate(entry.labelKey)}
                      {entry.id === "approvals" && <PendingBadge />}
                    </Link>
                  );
                })}
              </section>
            );
          })}
        </SheetContent>
      </Sheet>
    </>
  );
};
