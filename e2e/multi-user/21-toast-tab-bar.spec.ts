import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// Toasts on a phone (under md) sit above the 56 px bottom tab bar, so their
// "Annuler" action stays tappable. The undoable tag deletion raises the toast.

const people = actors();
const tagName = unique("Toast");

async function phone(browser: Browser, width: number) {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width, height: 780 },
    isMobile: true,
    hasTouch: true,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
    {
      name,
      value: value.join("="),
      domain: new URL(baseUrl).hostname,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  return ctx;
}

test.beforeAll(async () => {
  const tag = await people.root.post("/api/tags", {
    name: tagName,
    color: "#bcd4e6",
  });
  expect(tag.status).toBe(201);
});

async function deleteTagAndOpenToast(page: Page) {
  await page.goto("/#/tags");
  await page
    .getByRole("button", { name: `Supprimer l'étiquette ${tagName}` })
    .click();
  // Deleting asks first (0403a166): confirm in the dialog.
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Supprimer", exact: true })
    .click();
  await expect(page.getByText("Étiquette supprimée")).toBeVisible();
}

for (const width of [360, 390, 430]) {
  test(`toast with Annuler sits above the tab bar at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await phone(browser, width);
    const page = await ctx.newPage();
    await deleteTagAndOpenToast(page);

    const nav = page.getByRole("navigation", { name: "Navigation principale" });
    const toast = page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Étiquette supprimée" });
    const undo = page.getByRole("button", { name: "Annuler" });
    await expect(undo).toBeVisible();
    const navBox = await nav.boundingBox();
    expect(navBox).not.toBeNull();

    // Sonner animates the toast in: poll until its final position is reached.
    await expect
      .poll(async () => {
        const toastBox = await toast.boundingBox();
        return (toastBox?.y ?? 0) + (toastBox?.height ?? 0);
      })
      .toBeLessThanOrEqual(navBox!.y);

    await undo.click();
    await expect(page.getByText(tagName, { exact: true })).toBeVisible();
    await ctx.close();
  });
}
