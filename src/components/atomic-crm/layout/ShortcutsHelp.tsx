import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorBoundary, type FallbackProps } from "react-error-boundary";
import { useStore, useTranslate } from "ra-core";

import {
  setSingleKeyShortcutsEnabled,
  useShortcut,
} from "@/hooks/useShortcuts";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ErrorState } from "../misc/ErrorState";
import { OPEN_SHORTCUTS_HELP_EVENT } from "./shortcutsHelpEvent";

const importDialog = () => import("./ShortcutsHelpDialog");

/**
 * A rejected import stays cached inside a lazy component, so a retry needs a
 * fresh one.
 */
const createLazyDialog = (load: typeof importDialog) => lazy(load);

const DialogLoadError = ({
  error,
  resetErrorBoundary,
  onClose,
}: FallbackProps & { onClose: (open: boolean) => void }) => {
  const translate = useTranslate();
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogTitle className="sr-only">
          {translate("crm.errors.chunk_title")}
        </DialogTitle>
        <ErrorState
          error={error}
          title={translate("crm.errors.chunk_title")}
          message={translate("crm.errors.chunk_message")}
          onRetry={resetErrorBoundary}
        />
      </DialogContent>
    </Dialog>
  );
};

/** The "?" dialog: every registered shortcut, grouped. Loaded on first open. */
export const ShortcutsHelp = ({
  loadDialog = importDialog,
}: {
  /** Overridable so a failing import can be tested. */
  loadDialog?: typeof importDialog;
}) => {
  const [open, setOpen] = useState(false);
  // Mount the dialog on first open and keep it, so close animation and focus
  // return behave as before.
  const [loaded, setLoaded] = useState(false);
  const [LazyDialog, setLazyDialog] = useState(() =>
    createLazyDialog(loadDialog),
  );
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
    <ErrorBoundary
      fallbackRender={(props) => (
        <DialogLoadError {...props} onClose={setOpen} />
      )}
      onReset={() => setLazyDialog(() => createLazyDialog(loadDialog))}
    >
      <Suspense fallback={null}>
        <LazyDialog
          open={open}
          onOpenChange={setOpen}
          singleKey={singleKey}
          onSingleKeyChange={setSingleKey}
        />
      </Suspense>
    </ErrorBoundary>
  );
};
