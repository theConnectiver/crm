import html from "../../../../index.html?raw";

import { defaultTitle } from "./defaultConfiguration";
import { i18nProvider } from "../providers/commons/i18nProvider";

describe("brand and create title", () => {
  it("names the app Cosmo CRM in the default configuration and the browser tab", () => {
    expect(defaultTitle).toBe("Cosmo CRM");
    expect(html).toContain("<title>Cosmo CRM</title>");
    expect(html).not.toContain("Atomic CRM");
  });

  it("titles a creation dialog without the broken 'Créer Affaire' grammar", async () => {
    await i18nProvider.changeLocale("fr");
    const title = i18nProvider.translate("ra.page.create", { name: "Affaire" });
    expect(title).toBe("Création : Affaire");
    await i18nProvider.changeLocale("en");
  });
});
