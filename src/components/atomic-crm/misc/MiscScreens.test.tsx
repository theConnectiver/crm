import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";
import { NotFound } from "@/components/admin/not-found";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportPage } from "./ImportPage";

const ENGLISH = [
  /Import another/i,
  /Unable to import/i,
  /in progress/i,
  /Drop a file/i,
  /sample\.json/i,
  /not found/i,
  /Go back/i,
];

const FRENCH_FORBIDDEN = [/uploader/i, /commerciaux/i, /importer depuis json/i];

describe("Misc screens", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows the import page without any English label", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ImportPage />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(page.getByText("Importer des données", { exact: true }).first())
      .toBeVisible();
    await expect.element(page.getByText("fichier d'exemple")).toBeVisible();
    await expect
      .element(
        page.getByText("Déposez votre fichier ici, ou touchez pour le choisir"),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Importer", exact: true }))
      .toBeDisabled();
    const text = document.body.innerText;
    for (const pattern of ENGLISH) expect(text).not.toMatch(pattern);
    for (const pattern of FRENCH_FORBIDDEN) expect(text).not.toMatch(pattern);
  });

  it("titles the import page with a level-1 heading", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ImportPage />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(
        page.getByRole("heading", {
          level: 1,
          name: "Importer des données",
        }),
      )
      .toBeVisible();
  });

  it("carries the focus outline of the file drop zone on its container, not on the input", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ImportPage />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .poll(() => document.querySelector(".border-dashed"))
      .toBeTruthy();
    const container = document.querySelector<HTMLElement>(".border-dashed")!;
    container.focus();

    const input = container.querySelector("input")!;
    expect(getComputedStyle(container).outlineWidth).toBe("2px");
    expect(getComputedStyle(container).outlineStyle).not.toBe("none");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });

  it("previews the first 5 rows and a summary of a dropped CSV file, then enables the import", async () => {
    const lines = ["first_name,last_name"];
    for (let i = 1; i <= 8; i++) lines.push(`Ada${i},Lovelace`);
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ImportPage />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .poll(() => document.querySelector('input[type="file"]'))
      .toBeTruthy();
    const input =
      document.querySelector<HTMLInputElement>('input[type="file"]')!;
    await page
      .elementLocator(input)
      .upload(
        new File([lines.join("\n")], "contacts.csv", { type: "text/csv" }),
      );

    await expect.element(page.getByText(/8 lignes détectées/)).toBeVisible();
    await expect.element(page.getByText("Ada5", { exact: true })).toBeVisible();
    await expect
      .element(page.getByText("Ada6", { exact: true }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Importer", exact: true }))
      .toBeEnabled();
  });

  it("shows the not-found page in French with three links into the app", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <NotFound />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect.element(page.getByText("Page introuvable")).toBeVisible();
    const links = [
      { name: "Contacts", href: "/address-book" },
      { name: "Affaires", href: "/deals" },
      { name: "Accueil", href: "/" },
    ];
    for (const { name, href } of links) {
      const link = page.getByRole("link", { name, exact: true });
      await expect.element(link).toBeVisible();
      expect(link.element().getAttribute("href")).toBe(href);
      expect(
        link.element().getBoundingClientRect().height,
      ).toBeGreaterThanOrEqual(44);
    }
    const text = document.body.innerText;
    for (const pattern of ENGLISH) expect(text).not.toMatch(pattern);
  });
});
