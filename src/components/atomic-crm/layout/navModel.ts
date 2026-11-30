import {
  Bot,
  Building2,
  CalendarDays,
  Contact,
  DollarSign,
  Inbox,
  ListTodo,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Tag,
} from "lucide-react";
import type { ComponentType } from "react";
import { matchPath } from "react-router";

export type NavGroupId = "messaging" | "crm" | "server" | "tools";

export type NavItem = {
  id: string;
  /** Catalogue key of the label. */
  labelKey: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  group: NavGroupId;
  /** Shown to the super-admin only (the server refuses everyone else anyway). */
  superAdminOnly?: boolean;
};

const item = (
  id: string,
  to: string,
  icon: NavItem["icon"],
  group: NavGroupId,
  superAdminOnly = false,
): NavItem => ({
  id,
  labelKey: `crm.shell.items.${id}`,
  to,
  icon,
  group,
  superAdminOnly,
});

/** The sidebar entries, in display order. The route set is the same on every screen width. */
export const NAV_ITEMS: readonly NavItem[] = [
  item("mail", "/mail", Inbox, "messaging"),
  item("calendar", "/calendar", CalendarDays, "messaging"),
  item("address_book", "/address-book", Contact, "messaging"),
  item("devices", "/devices", Smartphone, "messaging"),
  item("companies", "/companies", Building2, "crm"),
  item("deals", "/deals", DollarSign, "crm"),
  item("tasks", "/tasks", ListTodo, "crm"),
  item("tags", "/tags", Tag, "crm"),
  item("administration", "/administration", Server, "server", true),
  item("system", "/system", ShieldCheck, "server", true),
  item("ai_access", "/ai-access", Bot, "tools", true),
  item("settings", "/settings", Settings, "tools"),
];

export const NAV_GROUPS: readonly NavGroupId[] = [
  "messaging",
  "crm",
  "server",
  "tools",
];

/** Entries a person may see: the Server and AI access entries need the super-admin. */
export const visibleNavItems = (isSuperAdmin: boolean): NavItem[] =>
  NAV_ITEMS.filter((entry) => isSuperAdmin || !entry.superAdminOnly);

/** The entry whose page contains `pathname`, if any. */
export const activeNavItem = (pathname: string): NavItem | undefined =>
  NAV_ITEMS.find((entry) =>
    matchPath({ path: entry.to, end: false }, pathname),
  );
