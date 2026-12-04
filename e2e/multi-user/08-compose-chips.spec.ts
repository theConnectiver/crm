import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-39, composer: addresses and attachments are chips that wrap inside the
// screen, every target is 44 px on a phone, and the screen stays French.

for (const width of [360, 390, 430, 1440]) {
  test(`recipient and attachment chips wrap without overflow at ${width} px`, async ({
    browser,
  }) => {
    const phone = width < 768;
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      isMobile: phone,
      hasTouch: phone,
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
    await page.getByRole("button", { name: "Private to root" }).click();
    await page.goto("/#/mail?compose=new");

    const to = page.getByRole("combobox", { name: "À" });
    await expect(to).toBeVisible();
    for (const address of [
      "a-rather-long-recipient-name@a-long-company-domain.example.test",
      "second.person@example.test",
      "third.person@example.test",
    ]) {
      await to.fill(address);
      await to.press(",");
    }
    await to.fill("oops");
    await to.press(";");
    await page
      .getByRole("button", { name: "Afficher le champ Cc", exact: true })
      .click();
    await expect(page.getByRole("combobox", { name: "Cc" })).toBeVisible();
    await page.getByTestId("attachment-input").setInputFiles({
      name: "a-very-long-attachment-file-name-for-the-quote-2026.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("x"),
    });
    await expect(page.getByText(/a-very-long-attachment/)).toBeVisible();

    const form = page.getByRole("form", { name: "Nouveau message" });
    const metrics = await form.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
      page: document.documentElement.scrollWidth,
      view: innerWidth,
    }));
    expect(metrics.scroll).toBeLessThanOrEqual(metrics.client);
    expect(metrics.page).toBeLessThanOrEqual(metrics.view);

    if (phone) {
      const buttons = form.locator(
        '[data-action="removeRecipient"], [data-action="removeAttachment"], [data-action="showCc"], [data-action="showBcc"]',
      );
      const count = await buttons.count();
      expect(count).toBeGreaterThan(4);
      for (let i = 0; i < count; i++) {
        const box = (await buttons.nth(i).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(43.5);
        expect(box.height).toBeGreaterThanOrEqual(43.5);
      }
    }
    await expect(form.getByText("Joindre un fichier")).toHaveCount(0);
    await expect(
      page.getByText("Déposez des fichiers ici pour les joindre"),
    ).toBeVisible();
    await context.close();
  });
}
