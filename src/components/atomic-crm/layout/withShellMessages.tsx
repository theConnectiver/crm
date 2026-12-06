import { I18nContextProvider, mergeTranslations } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import englishMessages from "ra-language-english";
import type { ReactNode } from "react";

import { englishCrmMessages } from "../providers/commons/englishCrmMessages";
import errorsEnglish from "../providers/commons/messages/errors.en";
import miscEnglish from "../providers/commons/messages/misc.en";
import shellEnglish from "../providers/commons/messages/shell.en";

const shellI18nProvider = polyglotI18nProvider(
  () =>
    mergeTranslations(
      englishMessages,
      englishCrmMessages,
      shellEnglish,
      errorsEnglish,
      miscEnglish,
    ),
  "en",
  [{ locale: "en", name: "English" }],
  { allowMissing: true },
);

/** Test helper: the English catalogue plus the shell texts, whatever the app catalogue holds. */
export const WithShellMessages = ({ children }: { children: ReactNode }) => (
  <I18nContextProvider value={shellI18nProvider}>
    {children}
  </I18nContextProvider>
);
