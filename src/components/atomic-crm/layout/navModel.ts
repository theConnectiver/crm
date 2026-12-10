import {
  BarChart3,
  Boxes,
  Bot,
  BrainCircuit,
  Building2,
  CalendarDays,
  ClipboardCheck,
  History,
  Contact,
  DollarSign,
  Ellipsis,
  Inbox,
  ListTodo,
  Route,
  MessageSquare,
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
  item("conversations", "/conversations", MessageSquare, "messaging"),
  item("calendar", "/calendar", CalendarDays, "messaging"),
  item("address_book", "/address-book", Contact, "messaging"),
  item("devices", "/devices", Smartphone, "messaging"),
  item("companies", "/companies", Building2, "crm"),
  item("deals", "/deals", DollarSign, "crm"),
  item("reports", "/reports", BarChart3, "crm"),
  item("tasks", "/tasks", ListTodo, "crm"),
  item("sequences", "/sequences", Route, "crm"),
  item("tags", "/tags", Tag, "crm"),
  item("objects", "/objects", Boxes, "crm"),
  item("administration", "/administration", Server, "server", true),
  item("system", "/system", ShieldCheck, "server", true),
  item("approvals", "/approvals", ClipboardCheck, "tools"),
  item("assistant", "/assistant", BrainCircuit, "tools"),
  item("activity", "/activity-log", History, "tools", true),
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

export type TabId = "mail" | "calendar" | "address_book" | "crm" | "more";

/** The four destinations of the phone tab bar; the fifth tab opens the sheet of all of them. */
export const TAB_ITEMS: readonly {
  id: Exclude<TabId, "more">;
  labelKey: string;
  to: string;
  icon: NavItem["icon"];
  /** Whether the open entry belongs to this tab. */
  owns: (entry: NavItem) => boolean;
}[] = [
  {
    id: "mail",
    labelKey: "crm.shell.items.mail",
    to: "/mail",
    icon: Inbox,
    owns: (entry) => entry.id === "mail",
  },
  {
    id: "calendar",
    labelKey: "crm.shell.items.calendar",
    to: "/calendar",
    icon: CalendarDays,
    owns: (entry) => entry.id === "calendar",
  },
  {
    id: "address_book",
    labelKey: "crm.shell.items.address_book",
    to: "/address-book",
    icon: Contact,
    owns: (entry) => entry.id === "address_book",
  },
  {
    id: "crm",
    labelKey: "crm.shell.groups.crm",
    to: "/companies",
    icon: Building2,
    owns: (entry) => entry.group === "crm",
  },
];

/** The icon of the fifth tab (the sheet of every destination). */
export const MORE_TAB_ICON = Ellipsis;
