import { expect, test } from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// A table-based newsletter (fixture folder "Lecteur"): fixed-width spacer
// cells beside a text cell must not squeeze the text into a one-character
// column, and a long unbroken URL must not widen the reader sideways.

test("table newsletter text keeps a readable width and long URLs wrap, at 1440 px", async ({
  browser,
}) => {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  await page.goto("/#/mail");
  await page
    .getByRole("button", { name: /Lecteur/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Newsletter en tableau" }).click();

  const reader = page.getByRole("region", { name: "Détail du message" });
  const frame = reader.frameLocator("iframe");
  await expect(frame.locator("#code")).toBeVisible();

  const cell = await frame.locator("#text").boundingBox();
  expect(cell!.width).toBeGreaterThan(200);

  const code = await frame.locator("#code").boundingBox();
  const lineHeight = await frame
    .locator("#text")
    .evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || 21);
  expect(code!.height).toBeLessThan(2 * lineHeight);

  const overflow = await frame.locator("body").evaluate((body) => ({
    scrollWidth: body.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await ctx.close();
});
