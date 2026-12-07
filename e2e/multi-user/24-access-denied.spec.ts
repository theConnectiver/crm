import { expect, test } from "@playwright/test";
import { account, freshAddress } from "./support.ts";
import { mainNav, signInThroughPage } from "./ui.ts";

// A signed-in user who opens a super-admin screen sees the access screen,
// not a silent redirect to the home page. The 404 page offers three links.

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
];

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} px`, () => {
    // Account c belongs to this file alone: the per-account sign-in budget
    // (10 per 15 min) is spent by "a" and "b" in the other specs of a full run.
    // Its own client address, so the sign-ins of this file never count against
    // the address the other specs of the run share.
    test.use({
      viewport,
      extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
    });

    test("a user opening an administration screen sees the access screen, not the home page", async ({
      page,
    }) => {
      await signInThroughPage(page, account("c"));
      await expect(mainNav(page)).toBeVisible();
      for (const path of ["/administration", "/system", "/ai-access"]) {
        await page.goto(`/#${path}`);
        await expect(
          page.getByText("Accès réservé à l'administrateur", { exact: true }),
        ).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`#${path}$`));
        const back = page.getByRole("button", { name: "Retour à l'accueil" });
        await expect(back).toBeVisible();
        if (viewport.width < 768) {
          const box = await back.boundingBox();
          expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        }
      }
    });

    test("the not-found page offers Contacts, Affaires and Accueil, each at least 44 px", async ({
      page,
    }) => {
      await signInThroughPage(page, account("c"));
      await expect(mainNav(page)).toBeVisible();
      await page.goto("/#/no-such-page");
      const content = page.locator("#main-content");
      await expect(
        content.getByRole("heading", { name: "Page introuvable" }),
      ).toBeVisible();
      for (const name of ["Contacts", "Affaires", "Accueil"]) {
        const link = content.getByRole("link", { name, exact: true });
        await expect(link).toBeVisible();
        const box = await link.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      }
      await content
        .getByRole("link", { name: "Affaires", exact: true })
        .click();
      await expect(page).toHaveURL(/#\/deals$/);
    });
  });
}
