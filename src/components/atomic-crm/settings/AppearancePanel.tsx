import { useTheme } from "@/components/admin/use-theme";
import type { Theme } from "@/components/admin/theme-context";

import { useT } from "./text";

const THEMES: Theme[] = ["light", "dark", "system"];

/** Light, dark or the system's choice; kept in this browser and used on every screen. */
export const AppearancePanel = () => {
  const t = useT();
  const { theme, setTheme } = useTheme();
  return (
    <fieldset className="flex max-w-[620px] flex-col">
      <legend className="pb-1.5 text-base font-semibold">
        {t("theme.title")}
      </legend>
      {THEMES.map((value) => (
        <label
          key={value}
          className="flex min-h-11 cursor-pointer items-center gap-2.5"
        >
          <input
            type="radio"
            name="theme"
            className="size-5 shrink-0 accent-primary"
            checked={theme === value}
            onChange={() => setTheme(value)}
          />
          <span>{t(`theme.${value}`)}</span>
        </label>
      ))}
      <p className="pt-2 text-xs text-muted-foreground">{t("theme.note")}</p>
    </fieldset>
  );
};
