import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Domains and overview of the Domaines et comptes screen (UI-13): the overview
// tiles lay out in 4, 2 and 1 columns, each DNS record row has one copy icon
// that puts the value on the clipboard, targets are 44 px on a phone and the
// page never scrolls sideways. The DNS check is not pressed: it asks the
// public DNS, which the local stack does not serve.

const open = async (
  browser: Browser,
  size: { width: number; height: number },
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: size,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(baseUrl).origin,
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
  return { context, page: await context.newPage() };
};

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const [width, columns] of [
  [1440, 4],
  [768, 2],
  [390, 1],
] as const) {
  test(`the overview tiles use ${columns} column(s) at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height: 900 });
    await page.goto("/#/administration");
    await expect(page.getByText("Messages en file")).toBeVisible();

    const count = await page
      .locator('[data-slot="overview-stats"]')
      .evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
      );
    expect(count).toBe(columns);
    await expect(
      page.locator('[data-slot="overview-stats"] [data-slot="skeleton"]'),
    ).toHaveCount(0);
    await expect(
      page.locator('[data-slot="overview-stats"]'),
    ).not.toContainText("–");
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
    await context.close();
  });
}

for (const width of [1440, 360, 390, 430]) {
  test(`a DNS record row has one copy icon that fills the clipboard at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, { width, height: 900 });
    await page.goto("/#/administration?tab=domains");
    await expect(
      page.getByRole("heading", { name: "cosmohpi.com", level: 2 }),
    ).toBeVisible();
    await expect(page.getByText("Pas encore vérifié.")).toBeVisible();
    // No status badge before a check: the one status lives in the header.
    await expect(page.locator("[data-status]")).toHaveCount(0);

    const rows = page.locator("tbody tr");
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(0);
    await expect(
      page.getByRole("button", { name: /^Copier la valeur de / }),
    ).toHaveCount(rowCount);

    const mx = page
      .getByRole("button", { name: /^Copier la valeur de MX / })
      .first();
    await mx.click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("10 mail.cosmohpi.com.");

    if (width < 768) {
      const box = (await mx.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
    await context.close();
  });
}
