import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Audit M17, dialogs: under 640 px the dialog fills the screen (p-6). It pads
// each edge with max(1.5rem, safe area), never 1.5rem plus the inset, and its
// close button clears the top and right insets. The insets are emulated with
// Emulation.setSafeAreaInsetsOverride (a CDP call), as in 14-shell-pwa-mobile.
// Screenshots go to MOB_SHOTS_DIR when it is set.

const SHOTS = process.env.MOB_SHOTS_DIR;

for (const width of [390, 360]) {
  for (const [label, insets, expected] of [
    [
      "with notch and home bar",
      { top: 47, bottom: 34, left: 40, right: 36 },
      ["47px", "36px", "34px", "40px"],
    ],
    [
      "without insets",
      { top: 0, bottom: 0, left: 0, right: 0 },
      ["24px", "24px", "24px", "24px"],
    ],
    [
      "with small insets, not added to the margin",
      { top: 10, bottom: 10, left: 10, right: 10 },
      ["24px", "24px", "24px", "24px"],
    ],
  ] as const) {
    test(`the full-screen dialog pads its edges ${label} at ${width} px`, async ({
      browser,
    }) => {
      const context = await browser.newContext({
        viewport: { width, height: 780 },
        locale: "fr-FR",
        isMobile: true,
        hasTouch: true,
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
      const session = await context.newCDPSession(page);
      await session.send("Emulation.setSafeAreaInsetsOverride", { insets });
      await page.goto("/#/tags");
      await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect
        .poll(async () =>
          dialog.evaluate((el) => {
            const s = getComputedStyle(el);
            return [
              s.paddingTop,
              s.paddingRight,
              s.paddingBottom,
              s.paddingLeft,
            ];
          }),
        )
        .toEqual(expected);
      const close = await dialog
        .getByRole("button", { name: "Fermer" })
        .boundingBox();
      expect(close!.y).toBeGreaterThanOrEqual(insets.top);
      expect(close!.x + close!.width).toBeLessThanOrEqual(width - insets.right);
      if (SHOTS && insets.top === 47) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/M17-dialog__${width}.png` });
      }
      await context.close();
    });
  }
}
