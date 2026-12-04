import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-41: the advanced filters run on the server over the whole folder. The
// "Dossiers" folder of root holds 120 messages; the 3 with an attachment all lie
// beyond the first page of 50.

const SIZES = [360, 390, 430, 1440];

for (const width of SIZES) {
  test(`"Avec pièce jointe" returns the 3 attachments of 120 messages at ${width} px`, async ({
    browser,
  }) => {
    const mobile = width < 768;
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
      locale: "fr-FR",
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
    await page.goto("/#/mail");
    if (mobile) {
      // On a phone the folders fold behind one button.
      await page.getByRole("button", { name: /Boîtes et dossiers/ }).click();
    }
    await page
      .getByRole("button", { name: /Dossiers/ })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "Dossier 0", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Piece jointe 1" }),
    ).toHaveCount(0);

    await page.getByRole("button", { name: "Recherche avancée" }).click();
    const filtered = page.waitForResponse(
      (r) =>
        r.url().includes("hasAttachment=true") &&
        r.url().includes("/messages?") &&
        r.ok(),
    );
    await page.getByText("Avec pièce jointe").click();
    await filtered;

    for (const n of [1, 2, 3]) {
      await expect(
        page.getByRole("button", { name: `Piece jointe ${n}` }),
      ).toBeVisible();
    }
    await expect(
      page.getByRole("button", { name: "Dossier 0", exact: true }),
    ).toHaveCount(0);

    if (mobile) {
      const small = await page.evaluate(() => {
        const targets = document.querySelectorAll(
          'label:has(input[type="checkbox"]), input[type="date"], input:not([type]):not([aria-hidden]), button[aria-label]',
        );
        const root = document.querySelector('[role="region"]') ?? document.body;
        return [...targets]
          .filter((el) => root.contains(el))
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height, t: el.outerHTML.slice(0, 80) };
          })
          .filter((r) => r.w > 0 && r.h > 0 && r.h < 43.5);
      });
      expect(small).toEqual([]);
    }
    await context.close();
  });
}
