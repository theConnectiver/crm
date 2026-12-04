import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";
import {
  PHONE_MAX_WIDTH,
  UI_WIDTHS,
  smallTargets,
} from "../support/uiProbe.ts";

// UI-03 (states kit), measured in the real app at 360, 390, 430 and 1440 px:
// a forced HTTP 500 on a list shows an icon, a French sentence and a retry
// icon with a tooltip, and the retry refetches once and brings the list back.

test.use({ actionTimeout: 10_000 });

async function openApp(
  browser: Browser,
  size: { width: number; height: number },
): Promise<{ context: BrowserContext; page: Page }> {
  const [name, ...value] = sessionCookies().root.split("=");
  const context = await browser.newContext({
    viewport: size,
    isMobile: size.width <= PHONE_MAX_WIDTH,
    hasTouch: size.width <= PHONE_MAX_WIDTH,
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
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
  return { context, page: await context.newPage() };
}

for (const size of UI_WIDTHS) {
  test(`a failed load shows the error state and retries once at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    let failing = true;
    let healthyReads = 0;
    await page.route(/\/api\/companies_summary(\?|$)/, (route) => {
      if (failing) {
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ statusCode: 500, message: "boom" }),
        });
      }
      healthyReads += 1;
      return route.continue();
    });
    await page.goto("/#/companies");

    // The query client retries a failed read before it reports it.
    const alert = page.locator("main").getByRole("alert");
    await expect(alert).toContainText("Impossible de charger les données", {
      timeout: 20_000,
    });
    await expect(alert).toContainText(
      "Le serveur a rencontré un problème. Réessayez dans un instant.",
    );
    await expect(alert.locator('[data-slot="error-icon"]')).toBeVisible();
    await expect(page.locator("body")).not.toContainText("boom");

    const retry = alert.getByRole("button", { name: "Réessayer" });
    const box = await retry.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(
      size.width <= PHONE_MAX_WIDTH ? 44 : 32,
    );
    if (size.width > PHONE_MAX_WIDTH) {
      await retry.hover();
      await expect(
        page.locator("[data-slot=tooltip-content]", { hasText: "Réessayer" }),
      ).toBeVisible();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (size.width <= PHONE_MAX_WIDTH) {
      const small = await smallTargets(page);
      expect(small).toEqual([]);
    }

    failing = false;
    await retry.click();
    await expect(alert).toHaveCount(0);
    expect(healthyReads).toBe(1);
    await context.close();
  });
}
