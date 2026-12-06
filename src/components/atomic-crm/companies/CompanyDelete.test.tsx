import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";
import { vi } from "vitest";
import { i18nProvider } from "../providers/commons/i18nProvider";

import { buildCompany, StoryWrapper } from "@/test/StoryWrapper";
import type { Company } from "../types";
import { CompanyList } from "./CompanyList";

const renderList = (companies: Company[], remove = vi.fn()) =>
  render(
    <StoryWrapper
      i18nProvider={i18nProvider}
      data={{ companies }}
      dataProvider={{ delete: remove }}
    >
      <ResourceContextProvider value="companies">
        <CompanyList />
      </ResourceContextProvider>
    </StoryWrapper>,
  );

describe("Company deletion and compact row", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
    await page.viewport(390, 844);
  });
  afterEach(async () => {
    await page.viewport(1440, 900);
  });

  it.each([360, 390, 430])(
    "shows contacts, deals and a short date under the name at %i px",
    async (width) => {
      // Arrange
      await page.viewport(width, 844);
      await renderList([
        buildCompany({
          id: 1,
          name: "Acme",
          nb_contacts: 3,
          nb_deals: 2,
          created_at: "2025-12-04T12:00:00.000Z",
        }),
      ]);

      // Act + Assert
      await expect
        .poll(() => document.querySelector("tbody tr")?.textContent)
        .toContain("3 contacts · 2 affaires · 4 déc.");
      const de = document.documentElement;
      expect(de.scrollWidth).toBeLessThanOrEqual(de.clientWidth);
    },
  );

  it("hides the row at once, drops the counter and names the company in the toast, then Annuler restores it", async () => {
    // Arrange
    const remove = vi.fn().mockResolvedValue({ data: { id: 1 } });
    const screen = await renderList(
      [
        buildCompany({ id: 1, name: "Acme" }),
        buildCompany({ id: 2, name: "Globex" }),
      ],
      remove,
    );
    await expect
      .element(
        screen.getByRole("heading", { level: 1, name: /^Entreprises ?, 2$/ }),
      )
      .toBeVisible();
    const trash = page.getByRole("button", {
      name: "Supprimer l'entreprise Acme",
    });
    const box = (trash.element() as HTMLElement).getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);

    // Act
    await trash.click();

    // Assert: toast with the name, row gone, counter 1, nothing sent yet
    await expect
      .element(page.getByText("Entreprise Acme supprimée"))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .not.toBeInTheDocument();
    await expect
      .element(
        screen.getByRole("heading", { level: 1, name: /^Entreprises ?, 1$/ }),
      )
      .toBeVisible();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(remove).not.toHaveBeenCalled();

    // Act: Annuler
    await page.getByRole("button", { name: "Annuler" }).click();

    // Assert: restored, still nothing sent
    await expect
      .element(screen.getByRole("link", { name: /Acme/ }))
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("heading", { level: 1, name: /^Entreprises ?, 2$/ }),
      )
      .toBeVisible();
    expect(remove).not.toHaveBeenCalled();
  });

  it("goes to the list at once from the record, keeps the toast, and sends the DELETE only when it ends", async () => {
    // Arrange
    await page.viewport(1440, 900);
    const remove = vi.fn().mockResolvedValue({ data: { id: 1 } });
    await render(
      <StoryWrapper
        i18nProvider={i18nProvider}
        data={{ companies: [buildCompany({ id: 1, name: "Acme" })] }}
        dataProvider={{ delete: remove }}
        // The app's own routes render the record page at this entry.
        initialEntries={["/companies/1/show"]}
      >
        {null}
      </StoryWrapper>,
    );

    // Act
    await page.getByRole("button", { name: "Supprimer" }).click();

    // Assert: on the list already, toast up, nothing sent, company hidden
    await expect
      .element(
        page.getByRole("heading", { level: 1, name: /^Entreprises ?, 0$/ }),
      )
      .toBeVisible();
    await expect
      .element(page.getByText("Entreprise Acme supprimée"))
      .toBeVisible();
    expect(remove).not.toHaveBeenCalled();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(0);

    // Assert: the DELETE is sent when the undo delay ends
    await expect
      .poll(() => remove.mock.calls.length, { timeout: 9000 })
      .toBe(1);
  }, 15000);

  it("brings the company back in the list and sends nothing when Annuler is pressed after leaving the record", async () => {
    // Arrange
    await page.viewport(1440, 900);
    const remove = vi.fn().mockResolvedValue({ data: { id: 1 } });
    await render(
      <StoryWrapper
        i18nProvider={i18nProvider}
        data={{ companies: [buildCompany({ id: 1, name: "Acme" })] }}
        dataProvider={{ delete: remove }}
        // The app's own routes render the record page at this entry.
        initialEntries={["/companies/1/show"]}
      >
        {null}
      </StoryWrapper>,
    );
    await page.getByRole("button", { name: "Supprimer" }).click();
    await expect
      .element(page.getByText("Entreprise Acme supprimée"))
      .toBeVisible();

    // Act
    await page.getByRole("button", { name: "Annuler" }).click();

    // Assert
    await expect
      .element(
        page.getByRole("heading", { level: 1, name: /^Entreprises ?, 1$/ }),
      )
      .toBeVisible();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(remove).not.toHaveBeenCalled();
  });
});
