import { mergeScreenCatalogues } from "./index";
import { describe, expect, it } from "vitest";
import { i18nProvider } from "../i18nProvider";

const sources = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"],
  { query: "?raw", import: "default", eager: true },
);

// Literal keys passed to translate("...") or i18nKey="...".
const usedKeys = (): Map<string, string> => {
  const keys = new Map<string, string>();
  const pattern =
    /(?:translate\(\s*|i18nKey=)["']([A-Za-z0-9_.]+\.[A-Za-z0-9_.]+)["']/g;
  for (const [file, text] of Object.entries(sources)) {
    for (const match of text.matchAll(pattern)) {
      keys.set(match[1], file);
    }
  }
  return keys;
};

describe("screen catalogue merge", () => {
  it("merges every screen file and lets a later file add keys to the same branch", () => {
    const merged = mergeScreenCatalogues({
      "./a.fr.ts": { default: { crm: { a: { title: "A" } } } },
      "./b.fr.ts": { default: { crm: { b: { title: "B" }, a: { sub: "S" } } } },
    });

    expect(merged).toEqual({
      crm: { a: { title: "A", sub: "S" }, b: { title: "B" } },
    });
  });

  it("exposes the shared primitives texts in the french catalogue", async () => {
    await i18nProvider.changeLocale("fr");

    expect(i18nProvider.translate("crm.common.file")).toBe("Fichier");
    expect(i18nProvider.translate("ra.action.toggle_theme")).toBe(
      "Changer de thème",
    );
    expect(
      i18nProvider.translate("crm.common.page_range", {
        offsetBegin: 1,
        offsetEnd: 10,
        total: 42,
      }),
    ).toBe("1-10 sur 42");
  });

  it("defines in french every key the theme toggle and empty table use", async () => {
    await i18nProvider.changeLocale("fr");

    expect(i18nProvider.translate("ra.navigation.no_results")).toBe(
      "Aucun résultat.",
    );
    expect(i18nProvider.translate("ra.action.toggle_theme")).toBe(
      "Changer de thème",
    );
    expect(i18nProvider.translate("ra.theme.light")).toBe("Clair");
    expect(i18nProvider.translate("ra.theme.dark")).toBe("Sombre");
    expect(i18nProvider.translate("ra.theme.system")).toBe("Système");
  });

  it("has no translation key used by src/ missing from the french catalogue", async () => {
    await i18nProvider.changeLocale("fr");

    const missing = [...usedKeys()]
      .filter(([key]) => i18nProvider.translate(key) === key)
      .map(([key, file]) => `${key} (${file})`);

    expect(missing).toEqual([]);
  });
});
