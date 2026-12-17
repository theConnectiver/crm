import { useEffect, useState } from "react";
import { useStore, useTranslate } from "ra-core";

import {
  setSingleKeyShortcutsEnabled,
  useRegisteredShortcuts,
  useShortcut,
  type ShortcutGroup,
} from "@/hooks/useShortcuts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Kbd } from "@/components/ui/kbd";
import { OPEN_SHORTCUTS_HELP_EVENT } from "./shortcutsHelpEvent";

const GROUP_ORDER: readonly ShortcutGroup[] = [
  "global",
  "navigation",
  "screen",
];

const isApple = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

const keyLabel = (step: string) =>
  step === "Mod"
    ? isApple()
      ? "⌘"
      : "Ctrl"
    : step.length === 1
      ? step.toUpperCase()
      : step;

/** The "?" dialog: every registered shortcut, grouped. */
export const ShortcutsHelp = () => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const shortcuts = useRegisteredShortcuts();
  const [singleKey, setSingleKey] = useStore("shortcuts.singleKey", true);

  useEffect(() => {
    setSingleKeyShortcutsEnabled(singleKey);
    return () => setSingleKeyShortcutsEnabled(true);
  }, [singleKey]);

  // The account menu opens the dialog without a keyboard shortcut.
  useEffect(() => {
    const open = () => setOpen(true);
    window.addEventListener(OPEN_SHORTCUTS_HELP_EVENT, open);
    return () => window.removeEventListener(OPEN_SHORTCUTS_HELP_EVENT, open);
  }, []);

  // Ctrl/Cmd+/ is a modifier combo: it stays live when single-key shortcuts
  // are off, so the setting can always be reached again.
  useShortcut({
    id: "shortcuts-help",
    group: "global",
    labelKey: "crm.shell.shortcuts.help",
    combos: [["?"], ["Mod", "/"]],
    allowInEditable: true,
    handler: () => setOpen(true),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{translate("crm.shell.shortcuts.title")}</DialogTitle>
          <DialogDescription>
            {translate("crm.shell.shortcuts.description")}
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center justify-between gap-4 text-sm">
          <span>{translate("crm.shell.shortcuts.single_key")}</span>
          <Switch
            checked={singleKey}
            onCheckedChange={(checked) => setSingleKey(checked)}
          />
        </label>
        {GROUP_ORDER.map((group) => {
          const rows = shortcuts.filter((entry) => entry.group === group);
          if (rows.length === 0) return null;
          return (
            <section key={group} className="grid gap-2">
              <h3 className="text-sm font-semibold">
                {translate(`crm.shell.shortcuts.groups.${group}`)}
              </h3>
              <dl className="grid gap-1.5">
                {rows.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-4"
                  >
                    <dt className="text-muted-foreground">
                      {translate(entry.labelKey)}
                    </dt>
                    <dd className="flex flex-wrap items-center justify-end gap-1">
                      {entry.combos.map((combo, comboIndex) => (
                        <span
                          key={combo.join("+")}
                          className="flex items-center gap-1"
                        >
                          {comboIndex > 0 ? (
                            <span className="text-xs text-muted-foreground">
                              {translate("crm.shell.shortcuts.or")}
                            </span>
                          ) : null}
                          {combo.map((step, stepIndex) => (
                            <span
                              key={`${step}-${stepIndex}`}
                              className="flex items-center gap-1"
                            >
                              {stepIndex > 0 && combo[0] !== "Mod" ? (
                                <span className="text-xs text-muted-foreground">
                                  {translate("crm.shell.shortcuts.then")}
                                </span>
                              ) : null}
                              <Kbd>{keyLabel(step)}</Kbd>
                            </span>
                          ))}
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </DialogContent>
    </Dialog>
  );
};
