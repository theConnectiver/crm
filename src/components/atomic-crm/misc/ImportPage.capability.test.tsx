import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider, type I18nProvider } from "ra-core";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportPage } from "./ImportPage";

const renderPage = (
  canManageUsers: boolean | undefined,
  locale: "en" | "fr" = "fr",
) => {
  const i18n = {
    ...i18nProvider,
    getLocale: () => locale,
  } as I18nProvider;
  i18nProvider.changeLocale(locale);
  return render(
    <StoryWrapper
      dataProvider={canManageUsers === undefined ? {} : { canManageUsers }}
    >
      <I18nContextProvider value={i18n}>
        <ImportPage />
      </I18nContextProvider>
    </StoryWrapper>,
  );
};

describe("Import page without user management", () => {
  it("hides the JSON import entry points and keeps the CSV import", async () => {
    await renderPage(false);

    await expect
      .element(page.getByText(/Un fichier CSV importe/))
      .toBeVisible();
    expect(document.body.innerText).not.toMatch(/fichier d.exemple|JSON/i);
    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    expect(
      document.querySelector('input[type="file"]')!.getAttribute("accept"),
    ).not.toMatch(/json/);
  });

  it("states that only a CSV file is accepted, in French", async () => {
    await renderPage(false, "fr");

    await expect
      .element(
        page.getByText(
          "Déposez un fichier CSV : un aperçu s'affiche avant l'import.",
        ),
      )
      .toBeVisible();
  });

  it("states that only a CSV file is accepted, in English", async () => {
    await renderPage(false, "en");

    await expect
      .element(
        page.getByText("Drop a CSV file: a preview shows before the import."),
      )
      .toBeVisible();
  });
});

describe("Import page with user management", () => {
  it("shows the JSON import entry points with the demo data provider", async () => {
    await renderPage(undefined);

    await expect.element(page.getByText(/fichier JSON/).first()).toBeVisible();
    await expect
      .element(page.getByText(/Modèle de fichier JSON/))
      .toBeVisible();
    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    expect(
      document.querySelector('input[type="file"]')!.getAttribute("accept"),
    ).toMatch(/json/);
  });
});
