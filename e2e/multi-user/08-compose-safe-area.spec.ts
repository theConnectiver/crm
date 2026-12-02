import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Audit M17, composer: on a phone with a notch and a home bar, the full-screen
// composer keeps its bottom bar and its header clear of the safe areas
// (Emulation.setSafeAreaInsetsOverride, a CDP call).

const INSETS = { top: 47, left: 20, bottom: 34, right: 20 };

for (const width of [390, 360]) {
  test(`the composer bar clears the safe areas at ${width} px`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width, height: 780 },
      isMobile: true,
      hasTouch: true,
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
    await page.route("**/messages/*/render*", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "content-security-policy": "default-src 'none'" },
        body: "<!doctype html><body><p>Hello</p></body>",
      }),
    );
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", {
      insets: INSETS,
    });
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();
    await page.getByRole("button", { name: "Répondre", exact: true }).click();
    const send = page.getByRole("button", { name: "Envoyer", exact: true });
    await expect(send).toBeVisible();

    const box = await send.evaluate((el) => {
      const bar = el.closest("div.border-t")!;
      const r = el.getBoundingClientRect();
      const dialog = el.closest('[role="dialog"]')!;
      const head = dialog.querySelector("strong")!.getBoundingClientRect();
      return {
        sendRight: r.right,
        sendBottom: r.bottom,
        width: innerWidth,
        height: innerHeight,
        barPadBottom: parseFloat(getComputedStyle(bar).paddingBottom),
        titleTop: head.top,
        titleLeft: head.left,
      };
    });
    expect(box.barPadBottom).toBeGreaterThanOrEqual(INSETS.bottom);
    expect(box.sendBottom).toBeLessThanOrEqual(box.height - INSETS.bottom);
    expect(box.sendRight).toBeLessThanOrEqual(box.width - INSETS.right);
    expect(box.titleTop).toBeGreaterThanOrEqual(INSETS.top);
    expect(box.titleLeft).toBeGreaterThanOrEqual(INSETS.left);
    await context.close();
  });
}
