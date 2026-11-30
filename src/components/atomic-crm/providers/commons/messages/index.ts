import { mergeTranslations } from "ra-core";

type Catalogue = Record<string, unknown>;
type Modules = Record<string, { default: Catalogue }>;

// Every `<screen>.fr.ts` / `<screen>.en.ts` file in this folder is merged into
// the catalogue. To add a screen's texts, drop a file here: no other change.
const frModules = import.meta.glob<{ default: Catalogue }>("./*.fr.ts", {
  eager: true,
}) as Modules;
const enModules = import.meta.glob<{ default: Catalogue }>("./*.en.ts", {
  eager: true,
}) as Modules;

export const mergeScreenCatalogues = (modules: Modules): Catalogue =>
  mergeTranslations(
    {},
    ...Object.keys(modules)
      .sort()
      .map((path) => modules[path].default),
  );

export const frenchScreenMessages = mergeScreenCatalogues(frModules);
export const englishScreenMessages = mergeScreenCatalogues(enModules);
