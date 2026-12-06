import { useEffect, useState } from "react";

import { Switch } from "@/components/ui/switch";

import { SaveStatus } from "./common";
import type { IntakePrefs, SettingsApi } from "./settingsApi";
import { useT } from "./text";

/** One surface: the row carries the single focus outline, not the switch. */
const ROW =
  "group/field-label flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md outline-0 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring has-[[data-disabled]]:cursor-default";

/** Réglages: what the server does on its own with incoming mail (INT-3; HUB-12 adds a switch). */
export const IntakeSwitches = ({
  api,
}: {
  api: Pick<SettingsApi, "intakePrefs" | "saveIntakePrefs">;
}) => {
  const t = useT();
  const [prefs, setPrefs] = useState<IntakePrefs>();
  const [state, setState] = useState("idle");

  useEffect(() => {
    let live = true;
    api
      .intakePrefs()
      .then((value) => live && setPrefs(value))
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [api]);

  const change = async (autoInvitations: boolean) => {
    if (!prefs) return;
    const previous = prefs;
    setState("idle");
    setPrefs({ ...prefs, autoInvitations });
    try {
      setPrefs(await api.saveIntakePrefs({ ...prefs, autoInvitations }));
      setState("saved");
    } catch {
      setPrefs(previous);
      setState("failed");
    }
  };

  return (
    <section className="flex max-w-[620px] flex-col gap-1 pt-4">
      <label className={ROW}>
        <span>{t("intake.auto_invitations")}</span>
        <Switch
          checked={prefs?.autoInvitations ?? false}
          disabled={!prefs}
          onCheckedChange={(next) => void change(next)}
          aria-label={t("intake.auto_invitations")}
        />
      </label>
      <SaveStatus state={state} />
    </section>
  );
};
