import { useNavigate } from "react-router";

import { useShortcuts } from "@/hooks/useShortcuts";
import { NAV_ITEMS } from "./navModel";

/** `g` then a letter: the key and the sidebar entry it opens. */
const GO_TARGETS = [
  { key: "c", navId: "address_book", labelKey: "go_contacts" },
  { key: "e", navId: "companies", labelKey: "go_companies" },
  { key: "d", navId: "deals", labelKey: "go_deals" },
  { key: "t", navId: "tasks", labelKey: "go_tasks" },
  { key: "m", navId: "mail", labelKey: "go_mail" },
] as const;

/** Go-to shortcuts for the everyday screens; routes come from the nav model. */
export const useNavigationShortcuts = () => {
  const navigate = useNavigate();
  useShortcuts(
    GO_TARGETS.flatMap(({ key, navId, labelKey }) => {
      const to = NAV_ITEMS.find((entry) => entry.id === navId)?.to;
      if (!to) return [];
      return [
        {
          id: `go-${navId}`,
          group: "navigation" as const,
          labelKey: `crm.shell.shortcuts.${labelKey}`,
          combos: [["g", key]],
          handler: () => navigate(to),
        },
      ];
    }),
  );
};
