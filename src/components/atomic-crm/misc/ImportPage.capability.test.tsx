import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportPage } from "./ImportPage";

describe("Import page without user management", () => {
  it("hides the JSON import entry points and keeps the CSV import", async () => {
    await render(
      <StoryWrapper dataProvider={{ canManageUsers: false } as never}>
        <I18nContextProvider value={i18nProvider}>
          <ImportPage />
        </I18nContextProvider>
      </StoryWrapper>,
    );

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
});
