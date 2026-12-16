import { HttpError, I18nContextProvider, ListContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { ErrorState, ListErrorState } from "./ErrorState";

describe("ErrorState", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("explains a failed load in French and retries on demand", async () => {
    let retries = 0;
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ErrorState
            error={new HttpError("crm.errors.server", 500)}
            onRetry={() => {
              retries += 1;
            }}
          />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(page.getByText("Impossible de charger les données"))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          "Le serveur a rencontré un problème. Réessayez dans un instant.",
        ),
      )
      .toBeVisible();
    expect(
      (
        document.querySelector('[data-slot="error-icon"]') as SVGElement
      ).getBoundingClientRect().width,
    ).toBe(40);
    await page.getByRole("button", { name: "Réessayer" }).click();
    expect(retries).toBe(1);
    expect(document.body.innerText).not.toMatch(/Internal Server Error/i);
  });

  it("keeps the retry button at 44 px on a phone", async () => {
    await page.viewport(390, 844);
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ErrorState error={new HttpError("x", 500)} onRetry={() => {}} />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    const button = page.getByRole("button", { name: "Réessayer" });
    await expect.element(button).toBeVisible();
    const box = (await button.element()).getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it("leaves focus where it was: a widget error is announced, not focused", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <button type="button">Widget voisin</button>
          <ErrorState error={new HttpError("x", 500)} onRetry={() => {}} />
        </I18nContextProvider>
      </StoryWrapper>,
    );
    await page.getByRole("button", { name: "Widget voisin" }).click();

    await expect
      .element(page.getByText("Impossible de charger les données"))
      .toBeVisible();
    expect(document.activeElement?.textContent).toBe("Widget voisin");
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
  });

  it("shows nothing in a list that loaded and the error state in a list that failed", async () => {
    const context = (error: unknown) =>
      ({ error, refetch: async () => undefined }) as never;
    const { rerender } = await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ListContextProvider value={context(null)}>
            <ListErrorState />
          </ListContextProvider>
        </I18nContextProvider>
      </StoryWrapper>,
    );
    expect(document.querySelector('[role="alert"]')).toBeNull();

    await rerender(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <ListContextProvider value={context(new HttpError("x", 500))}>
            <ListErrorState />
          </ListContextProvider>
        </I18nContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(page.getByRole("button", { name: "Réessayer" }))
      .toBeVisible();
  });
});
