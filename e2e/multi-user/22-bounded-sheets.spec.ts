import { expect, test, type Browser } from "@playwright/test";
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

const signedIn = async (
  browser: Browser,
  viewport: { width: number; height: number },
) => {
  const context = await browser.newContext({
    viewport,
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
  return context;
};

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [430, 932],
  [1440, 900],
] as const) {
  test(`the task sheet is bounded at ${width} px`, async ({ browser }) => {
    const context = await signedIn(browser, { width, height });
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
      expect(Math.round(box.width)).toBeLessThanOrEqual(560);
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
    expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (width < 768) {
      // every target of the sheet, the close icon and the footer included
      const targets = sheet.locator(
        "button, [role=combobox], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea",
      );
      for (const target of await targets.all()) {
        const targetBox = await target.boundingBox();
        if (!targetBox) continue;
        expect(
          targetBox.height,
          (await target.evaluate((el) => el.outerHTML)).slice(0, 120),
        ).toBeGreaterThanOrEqual(44);
      }
      const close = (await sheet
        .getByRole("button", { name: "Fermer" })
        .boundingBox())!;
      expect(close.width).toBeGreaterThanOrEqual(44);
    }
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
    await context.close();
  });
}

// The create contact form is the long one; its last field is Responsable (the
// organization hint under Entreprise was removed with the single company
// field). Its sticky footer must leave that last field fully visible once
// scrolled. The 420 px height emulates the on-screen keyboard
// taking the lower half of the screen (a reduced visual viewport).
for (const width of [360, 390, 430]) {
  for (const height of [844, 420]) {
    test(`the long contact form keeps its last field above the footer at ${width}x${height}`, async ({
      browser,
    }) => {
      const context = await signedIn(browser, { width, height });
      const page = await context.newPage();
      await page.goto("/#/contacts/create");
      const hint = page.getByRole("combobox", { name: "Responsable" });
      await expect(hint).toBeVisible();
      const footer = page.getByRole("toolbar");
      await expect(footer).toBeVisible();

      await hint.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      for (const target of [
        hint,
        page.getByRole("button", { name: "Enregistrer" }),
      ]) {
        await target.scrollIntoViewIfNeeded();
      }
      const hintBox = (await hint.boundingBox())!;
      const footerBox = (await footer.boundingBox())!;
      expect(intersects(hintBox, footerBox)).toBe(false);
      expect(hintBox.y).toBeGreaterThanOrEqual(0);
      for (const button of await footer.getByRole("button").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await context.close();
    });
  }
}
