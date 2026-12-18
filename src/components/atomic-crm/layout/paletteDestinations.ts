import { Home, Users } from "lucide-react";

import { visibleNavItems, type NavItem } from "./navModel";

const normalize = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

// Reachable from the palette only: the home page and the CRM contact records
// have no sidebar entry.
const EXTRA_DESTINATIONS: readonly NavItem[] = [
  {
    id: "home",
    labelKey: "crm.shell.home",
    to: "/",
    icon: Home,
    group: "sales",
  },
  {
    id: "crm_contacts",
    labelKey: "crm.shell.crm_contacts",
    to: "/contacts",
    icon: Users,
    group: "sales",
  },
];

/**
 * The screens the palette offers: every sidebar entry the person may see, then
 * the extras. `typed` filters on the label without accents or case; the label
 * is taken from `labelOf` (the translation function).
 */
export const paletteDestinations = (
  typed: string,
  isSuperAdmin: boolean,
  labelOf: (key: string) => string = (key) => key,
  canRead?: (entity: string) => boolean,
): NavItem[] => {
  const all = [
    ...visibleNavItems(isSuperAdmin, canRead),
    ...EXTRA_DESTINATIONS,
  ];
  const needle = normalize(typed.trim());
  if (needle === "") return all;
  return all.filter((entry) =>
    normalize(labelOf(entry.labelKey)).includes(needle),
  );
};
