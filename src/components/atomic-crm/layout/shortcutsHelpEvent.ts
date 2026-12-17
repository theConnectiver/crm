export const OPEN_SHORTCUTS_HELP_EVENT = "crm:open-shortcuts-help";

/** Opens the keyboard-shortcuts dialog from anywhere, with no key involved. */
export const openShortcutsHelp = () =>
  window.dispatchEvent(new Event(OPEN_SHORTCUTS_HELP_EVENT));
