import { expect, test, type Browser } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";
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
      html: getComputedStyle(document.documentElement).backgroundColor,
      body: getComputedStyle(document.body).backgroundColor,
      overflow:
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    }));
    expect(edge).toEqual({ html: DARK_CANVAS, body: DARK_CANVAS, overflow: 0 });
  });
}

async function signedInContext(
  browser: Browser,
  options: { width: number; height: number },
) {
  const context = await browser.newContext({
    viewport: options,
    locale: "fr-FR",
    colorScheme: "dark",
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
}

test("dark mode on the mail reader route at 390 px: dark html and body, no overflow", async ({
  browser,
}) => {
  const context = await signedInContext(browser, { width: 390, height: 844 });
  const page = await context.newPage();
  await page.goto("/#/mail");
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  const edge = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
    overflow:
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  }));
  expect(edge).toEqual({ html: DARK_CANVAS, body: DARK_CANVAS, overflow: 0 });
  await context.close();
});

test("dark theme forced with a light OS: theme-color metas turn dark", async ({
  browser,
}) => {
  const context = await signedInContext(browser, { width: 1280, height: 800 });
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/#/settings");
  await page.getByText("Apparence", { exact: true }).first().click();
  await page.getByRole("radio", { name: "Sombre" }).check();

  await expect(page.locator("html")).toHaveClass(/dark/);
  const metas = page.locator('meta[name="theme-color"]');
  await expect(metas.first()).toHaveAttribute("content", "#0b0b10");
  await expect(metas.last()).toHaveAttribute("content", "#0b0b10");
  const edge = await page.evaluate(() => ({
    html: getComputedStyle(document.documentElement).backgroundColor,
    body: getComputedStyle(document.body).backgroundColor,
    scheme: document.documentElement.style.colorScheme,
  }));
  expect(edge).toEqual({
    html: DARK_CANVAS,
    body: DARK_CANVAS,
    scheme: "dark",
  });
  await context.close();
});
