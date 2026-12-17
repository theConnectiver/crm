import { useTranslate } from "ra-core";

import {
  useRegisteredShortcuts,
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

interface ShortcutsHelpDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  singleKey: boolean;
  onSingleKeyChange: (enabled: boolean) => void;
}

/** The dialog body, split out so it loads only when first opened. */
export default function ShortcutsHelpDialog({
  open,
  onOpenChange,
  singleKey,
  onSingleKeyChange,
}: ShortcutsHelpDialogProps) {
  const translate = useTranslate();
  const shortcuts = useRegisteredShortcuts();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
            onCheckedChange={(checked) => onSingleKeyChange(checked)}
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
}
