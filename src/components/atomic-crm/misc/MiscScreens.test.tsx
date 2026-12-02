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
      .element(page.getByText("Importer depuis un fichier JSON"))
      .toBeVisible();
    await expect.element(page.getByText("fichier d'exemple")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Importer" }))
      .toBeVisible();
    const text = document.body.innerText;
    for (const pattern of ENGLISH) expect(text).not.toMatch(pattern);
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
          name: "Importer depuis un fichier JSON",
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

  it("shows the not-found page in French with a link back to the home page", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <NotFound />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect.element(page.getByText("Page introuvable")).toBeVisible();
    const back = page.getByRole("link", { name: "Retour à l'accueil" });
    await expect.element(back).toBeVisible();
    expect(back.element().getAttribute("href")).toMatch(/\/$/);
    const text = document.body.innerText;
    for (const pattern of ENGLISH) expect(text).not.toMatch(pattern);
  });
});
