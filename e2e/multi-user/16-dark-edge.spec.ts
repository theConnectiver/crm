import { expect, test } from "@playwright/test";
import { freshAddress } from "./support.ts";
import { LOGIN_URL } from "./ui.ts";

// UIR-1: in dark mode no light strip shows at the edge of the page on a phone.
// The status bar colour (theme-color) follows the scheme, the page background
// is the dark canvas, and nothing is wider than the viewport.

const WIDTHS = [360, 390, 430] as const;
const DARK_CANVAS = "rgb(11, 11, 16)";

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

for (const width of WIDTHS) {
  test(`dark mode at ${width} px: dark status bar colour, dark page, no overflow`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.setViewportSize({ width, height: 844 });
    await page.goto(LOGIN_URL);
    await expect(page.getByLabel("Adresse e-mail")).toBeVisible();

    const dark = page.locator(
      'meta[name="theme-color"][media="(prefers-color-scheme: dark)"]',
    );
    await expect(dark).toHaveAttribute("content", "#0b0b10");

    const edge = await page.evaluate(() => ({
      body: getComputedStyle(document.body).backgroundColor,
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    }));
    expect(edge).toEqual({ body: DARK_CANVAS, overflow: 0 });
  });
}
