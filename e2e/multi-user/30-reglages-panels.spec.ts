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

// UI-22: the Profil, Signature and Sessions panels of Réglages. A user sees no
// admin-only sentence in Profil; Signature has one preview and no radio button;
// Sessions names each device "Appareil · Navigateur" with the current session
// first. All at 360, 390 and 430 px with targets of at least 44 px.

test.use({ actionTimeout: 10_000 });

async function openApp(
  browser: Browser,
  size: { width: number; height: number },
  who: "a" | "root",
): Promise<{ context: BrowserContext; page: Page }> {
  const [name, ...value] = sessionCookies()[who].split("=");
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

const noSidewaysScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

for (const size of UI_WIDTHS) {
  const phone = size.width <= PHONE_MAX_WIDTH;

  test(`Profil shows a password row and no admin sentence at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size, "a");
    await page.goto("/#/settings?tab=profile");
    const region = page.getByRole("region", { name: "Profil", exact: true });
    await expect(
      region.getByText("Utilisateur", { exact: true }),
    ).toBeVisible();
    await expect(
      region.getByText("Mot de passe", { exact: true }),
    ).toBeVisible();
    await expect(region.getByText(/@/)).toHaveCount(1);
    await expect(
      page.getByText("Le compte se gère dans Domaines et comptes."),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Changer le mot de passe" }),
    ).toHaveCount(0);
    if (phone) expect(await smallTargets(page)).toEqual([]);
    expect(await noSidewaysScroll(page)).toBe(true);
    await context.close();
  });

  test(`Signature has one preview and no radio button at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size, "a");
    await page.goto("/#/settings?tab=signature");
    const region = page.getByRole("region", { name: "Signature", exact: true });
    await expect(
      region.getByRole("textbox", { name: "Signature" }),
    ).toBeVisible();
    await expect(region.getByText("Aperçu en bas d'un message")).toHaveCount(1);
    await expect(region.locator('input[type="radio"]')).toHaveCount(0);
    if (phone) expect(await smallTargets(page)).toEqual([]);
    expect(await noSidewaysScroll(page)).toBe(true);
    await context.close();
  });

  test(`Sessions lists "Appareil · Navigateur" with the current session first at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size, "a");
    await page.goto("/#/settings?tab=sessions");
    const region = page.getByRole("region", { name: "Sessions", exact: true });
    const first = region.getByRole("listitem").first();
    await expect(first).toContainText("Session actuelle");
    await expect(first).toContainText("·");
    if (phone) expect(await smallTargets(page)).toEqual([]);
    expect(await noSidewaysScroll(page)).toBe(true);
    await context.close();
  });
}

test("the super-admin sees the sentence and a link to Domaines et comptes", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[3], "root");
  await page.goto("/#/settings?tab=profile");
  const region = page.getByRole("region", { name: "Profil", exact: true });
  await expect(
    region.getByText("Le compte se gère dans Domaines et comptes."),
  ).toBeVisible();
  await expect(
    region.getByRole("link", { name: "Changer le mot de passe" }),
  ).toHaveAttribute("href", /administration/);
  await context.close();
});
