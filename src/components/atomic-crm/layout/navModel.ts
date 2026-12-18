import {
  BarChart3,
  Boxes,
  Bot,
  BrainCircuit,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Contact,
  DollarSign,
  Ellipsis,
  History,
  Inbox,
  LayoutDashboard,
  ListTodo,
  MessageSquare,
  Route,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Tag,
} from "lucide-react";
import type { ComponentType } from "react";
import { matchPath } from "react-router";

export type NavGroupId =
  "today" | "exchanges" | "sales" | "reporting" | "settings";

export type NavItem = {
  id: string;
  /** Catalogue key of the label. */
  labelKey: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  group: NavGroupId;
  /** Shown to the super-admin only (the server refuses everyone else anyway). */
  superAdminOnly?: boolean;
  /** Records entity the page lists: hidden when the role cannot read it. */
  entity?: string;
};

const item = (
  id: string,
  to: string,
  icon: NavItem["icon"],
  group: NavGroupId,
  superAdminOnly = false,
  entity?: string,
): NavItem => ({
  id,
  labelKey: `crm.shell.items.${id}`,
  to,
  icon,
  group,
  superAdminOnly,
  entity,
});

/** The sidebar entries, in display order. The route set is the same on every screen width. */
export const NAV_ITEMS: readonly NavItem[] = [
  item("cockpit", "/", LayoutDashboard, "today"),
  item("tasks", "/tasks", ListTodo, "today", false, "tasks"),
  item("calendar", "/calendar", CalendarDays, "today"),
  item("approvals", "/approvals", ClipboardCheck, "today"),
  item("mail", "/mail", Inbox, "exchanges"),
  item("conversations", "/conversations", MessageSquare, "exchanges"),
  item("assistant", "/assistant", BrainCircuit, "exchanges"),
  item("address_book", "/contacts", Contact, "sales", false, "contacts"),
  item("companies", "/companies", Building2, "sales", false, "companies"),
  item("deals", "/deals", DollarSign, "sales", false, "deals"),
  item("sequences", "/sequences", Route, "sales"),
  item("tags", "/tags", Tag, "sales", false, "tags"),
  item("reports", "/reports", BarChart3, "reporting", false, "deals"),
  item("objects", "/objects", Boxes, "reporting"),
  item("devices", "/devices", Smartphone, "settings"),
  item("activity", "/activity-log", History, "settings", true),
  item("administration", "/administration", Server, "settings", true),
  item("system", "/system", ShieldCheck, "settings", true),
  item("ai_access", "/ai-access", Bot, "settings", true),
  item("settings", "/settings", Settings, "settings"),
];

/** Display order of the groups. The last one is the collapsible footer of the sidebar. */
export const NAV_GROUPS: readonly NavGroupId[] = [
  "today",
  "exchanges",
  "sales",
  "reporting",
  "settings",
];

export const FOOTER_NAV_GROUP: NavGroupId = "settings";

/** The everyday groups, shown above the footer. */
export const MAIN_NAV_GROUPS: readonly NavGroupId[] = NAV_GROUPS.filter(
  (group) => group !== FOOTER_NAV_GROUP,
);

/** Entries a person may see: the Server and AI access entries need the super-admin. */
export const visibleNavItems = (
  isSuperAdmin: boolean,
  canRead: (entity: string) => boolean = () => true,
): NavItem[] =>
  NAV_ITEMS.filter(
    (entry) =>
      (isSuperAdmin || !entry.superAdminOnly) &&
      (!entry.entity || canRead(entry.entity)),
  );

/** The entry whose page contains `pathname`, if any. The home page only matches itself. */
export const activeNavItem = (pathname: string): NavItem | undefined =>
  NAV_ITEMS.find((entry) =>
    matchPath({ path: entry.to, end: entry.to === "/" }, pathname),
  );

export type TabId = "cockpit" | "mail" | "address_book" | "deals" | "more";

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
    id: "cockpit",
    labelKey: "crm.shell.items.cockpit",
    to: "/",
    icon: LayoutDashboard,
    owns: (entry) => entry.id === "cockpit",
  },
  {
    id: "mail",
    labelKey: "crm.shell.items.mail",
    to: "/mail",
    icon: Inbox,
    owns: (entry) => entry.id === "mail",
  },
  {
    id: "address_book",
    labelKey: "crm.shell.items.address_book",
    to: "/contacts",
    icon: Contact,
    owns: (entry) => entry.id === "address_book",
  },
  {
    id: "deals",
    labelKey: "crm.shell.items.deals",
    to: "/deals",
    icon: DollarSign,
    owns: (entry) => entry.id === "deals",
  },
];

/** The icon of the fifth tab (the sheet of every destination). */
export const MORE_TAB_ICON = Ellipsis;
