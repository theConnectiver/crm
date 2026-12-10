import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The app is an installable PWA: its manifest is linked and valid, and on iOS
// Safari (no install event) the install entry opens the manual how-to sheet.

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

test("the manifest is linked, served as a web manifest and valid", async ({
  page,
}) => {
  await page.goto("/");
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(href).toBeTruthy();
  const response = await page.request.get(new URL(href!, page.url()).href);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toContain(
    "application/manifest+json",
  );
  const manifest = await response.json();
  expect(manifest).toMatchObject({
    name: "COSMO CRM",
    display: "standalone",
  });
  expect(manifest.icons.length).toBeGreaterThan(0);
  for (const size of ["192x192", "512x512"]) {
    expect(
      manifest.icons.some((icon: { sizes: string }) => icon.sizes === size),
    ).toBe(true);
  }
});

test("on an iPhone the install entry opens the Add to Home Screen how-to", async ({
  browser,
}) => {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    userAgent: IPHONE_UA,
    viewport: { width: 390, height: 844 },
    locale: "fr-FR",
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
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
  const page = await ctx.newPage();
  await page.goto("/#/");

  await page.getByRole("button", { name: "Installer l'application" }).click();

  await expect(
    page.getByText("Touchez Partager puis « Sur l'écran d'accueil »."),
  ).toBeVisible();
  await ctx.close();
});
