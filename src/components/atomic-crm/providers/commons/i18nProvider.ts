import { mergeTranslations } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import englishMessages from "ra-language-english";
import frenchMessages from "ra-language-french";
import { englishCrmMessages } from "./englishCrmMessages";
import { frenchCrmMessages } from "./frenchCrmMessages";
import { englishScreenMessages, frenchScreenMessages } from "./messages";

const englishCatalog = mergeTranslations(
  englishMessages,
  englishCrmMessages,
  englishScreenMessages,
);

const frenchCatalog = mergeTranslations(
  englishCatalog,
  frenchMessages,
  frenchCrmMessages,
  frenchScreenMessages,
);

// The application is French by default; the browser language is not consulted.
export const getInitialLocale = (): "en" | "fr" => "fr";

export const i18nProvider = polyglotI18nProvider(
  (locale) => {
    if (locale === "fr") {
      return frenchCatalog;
    }
    return englishCatalog;
  },
  getInitialLocale(),
  [
    { locale: "en", name: "English" },
    { locale: "fr", name: "Français" },
  ],
  { allowMissing: true },
);

export const testI18nProvider = polyglotI18nProvider(
  () => englishCatalog,
  "en",
  [{ locale: "en", name: "English" }],
  { allowMissing: true },
);
