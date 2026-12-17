import { useShortcut } from "@/hooks/useShortcuts";

/**
 * Opens the command palette on Ctrl/Cmd+K anywhere, and on `/` outside a text
 * field, so a slash can still be typed in a search or a form.
 */
export const usePaletteShortcut = (onOpen: () => void) =>
  useShortcut({
    id: "search",
    group: "global",
    labelKey: "crm.shell.shortcuts.search",
    combos: [["Mod", "k"], ["/"]],
    handler: onOpen,
    allowInEditable: true,
    allowInDialog: true,
  });
