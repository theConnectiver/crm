import { lazy, Suspense, useEffect, useState } from "react";
import { useStore } from "ra-core";

import {
  setSingleKeyShortcutsEnabled,
  useShortcut,
} from "@/hooks/useShortcuts";
import { OPEN_SHORTCUTS_HELP_EVENT } from "./shortcutsHelpEvent";

const ShortcutsHelpDialog = lazy(() => import("./ShortcutsHelpDialog"));

/** The "?" dialog: every registered shortcut, grouped. Loaded on first open. */
export const ShortcutsHelp = () => {
  const [open, setOpen] = useState(false);
  // Mount the dialog on first open and keep it, so close animation and focus
  // return behave as before.
  const [loaded, setLoaded] = useState(false);
  const show = () => {
    setLoaded(true);
    setOpen(true);
  };
  const [singleKey, setSingleKey] = useStore("shortcuts.singleKey", true);

  useEffect(() => {
    setSingleKeyShortcutsEnabled(singleKey);
    return () => setSingleKeyShortcutsEnabled(true);
  }, [singleKey]);

  // The account menu opens the dialog without a keyboard shortcut.
  useEffect(() => {
    window.addEventListener(OPEN_SHORTCUTS_HELP_EVENT, show);
    return () => window.removeEventListener(OPEN_SHORTCUTS_HELP_EVENT, show);
  }, []);

  // Ctrl/Cmd+/ is a modifier combo: it stays live when single-key shortcuts
  // are off, so the setting can always be reached again.
  useShortcut({
    id: "shortcuts-help",
    group: "global",
    labelKey: "crm.shell.shortcuts.help",
    combos: [["?"], ["Mod", "/"]],
    allowInEditable: true,
    handler: show,
  });

  if (!loaded) return null;
  return (
    <Suspense fallback={null}>
      <ShortcutsHelpDialog
        open={open}
        onOpenChange={setOpen}
        singleKey={singleKey}
        onSingleKeyChange={setSingleKey}
      />
    </Suspense>
  );
};
