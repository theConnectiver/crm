import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { AccessDenied } from "./AccessDenied";

const ENGLISH = [/Access denied/i, /administrator only/i, /Go back/i];

describe("access denied screen", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
    await page.viewport(360, 740);
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("tells a non-admin in French that the screen is reserved, instead of redirecting", async () => {
    await render(
      <StoryWrapper>
        <I18nContextProvider value={i18nProvider}>
          <AccessDenied />
        </I18nContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(page.getByText("Accès réservé à l'administrateur"))
      .toBeVisible();
    const back = page.getByRole("button", { name: "Retour à l'accueil" });
    await expect.element(back).toBeVisible();
    expect(
      back.element().getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    const text = document.body.innerText;
    for (const pattern of ENGLISH) expect(text).not.toMatch(pattern);
  });
});
