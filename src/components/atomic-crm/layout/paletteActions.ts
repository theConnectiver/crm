import {
  CircleDollarSign,
  ListTodo,
  Mail,
  UserPlus,
} from "lucide-react";
import type { ComponentType } from "react";

export type PaletteAction = {
  id: string;
  labelKey: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
};

/** Creation shortcuts offered by the command palette. */
export const PALETTE_ACTIONS: readonly PaletteAction[] = [
  {
    id: "new_contact",
    labelKey: "crm.shell.new_contact",
    to: "/contacts/create",
    icon: UserPlus,
  },
  {
    id: "new_deal",
    labelKey: "crm.shell.new_deal",
    to: "/deals/create",
    icon: CircleDollarSign,
  },
  {
    id: "new_task",
    labelKey: "crm.shell.new_task",
    to: "/tasks/create",
    icon: ListTodo,
  },
  {
    id: "write_mail",
    labelKey: "crm.shell.write_mail",
    to: "/mail?compose=new",
    icon: Mail,
  },
];

const normalize = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * The creation shortcuts matching what is typed, on their translated label
 * (all of them while the field is empty).
 */
export const paletteActions = (
  typed: string,
  labelOf: (key: string) => string = (key) => key,
): readonly PaletteAction[] => {
  const needle = normalize(typed.trim());
  if (needle === "") return PALETTE_ACTIONS;
  return PALETTE_ACTIONS.filter((action) =>
    normalize(labelOf(action.labelKey)).includes(needle),
  );
};
