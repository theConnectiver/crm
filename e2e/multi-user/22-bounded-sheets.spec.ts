import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-05: the create sheet is bounded. At 1440 px it is a side sheet of at most
// 560 px anchored right with the sidebar still visible; at 360, 390 and 430 px
// it is a bottom sheet whose sticky footer covers no field. On open focus is on
// the first field, not on the close icon.

const intersects = (
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [430, 932],
  [1440, 900],
] as const) {
  test(`the task sheet is bounded at ${width} px`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height },
      extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
    });
    const [name, ...value] = sessionCookies().root.split("=");
    await context.addCookies([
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
    const page = await context.newPage();
    await page.goto("/#/tasks");
    await page.getByRole("button", { name: "Nouvelle tâche" }).click();

    const sheet = page.locator("[data-slot=drawer-popup]");
    await expect(sheet).toBeVisible();
    // the slide-in has finished when the sheet touches its edge
    await expect
      .poll(async () => {
        const b = await sheet.boundingBox();
        return b && Math.round(width >= 768 ? b.x + b.width : b.y + b.height);
      })
      .toBe(width >= 768 ? width : height);

    const box = (await sheet.boundingBox())!;
    if (width >= 768) {
      expect(box.width).toBeLessThanOrEqual(560);
      expect(Math.round(box.x + box.width)).toBe(width);
      // the modal hides the sidebar from the accessibility tree, so it is
      // located by tag; it must still be on screen and outside the sheet
      const nav = (await page.locator("nav").first().boundingBox())!;
      expect(nav.width).toBeGreaterThan(0);
      expect(intersects(nav, box)).toBe(false);
    } else {
      expect(Math.round(box.x)).toBe(0);
      expect(Math.round(box.width)).toBe(width);
      expect(Math.round(box.y + box.height)).toBe(height);
      expect(box.y).toBeGreaterThan(0);
    }

    // neutral focus: the first field, not the close icon
    await expect(page.getByLabel("Description")).toBeFocused();
    await expect(
      sheet.getByRole("button", { name: "Fermer" }),
    ).not.toBeFocused();

    // the footer covers no field
    const save = page.getByRole("button", { name: "Enregistrer" });
    const footer = (await save.locator("xpath=..").boundingBox())!;
    expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const fields = sheet.locator("input, textarea, [role=combobox], label");
    for (const field of await fields.all()) {
      await field.scrollIntoViewIfNeeded();
      const fieldBox = await field.boundingBox();
      if (!fieldBox) continue;
      const footerNow = (await save.locator("xpath=..").boundingBox())!;
      expect(intersects(fieldBox, footerNow) && fieldBox.height > 0).toBe(
        false,
      );
    }
    expect(footer.width).toBeGreaterThan(0);
    await context.close();
  });
}
