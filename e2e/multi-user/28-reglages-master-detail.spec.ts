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

// UI-17: Réglages is master-detail. At 1440 px a 220 px column of sections sits
// left of the open one; at 360, 390 and 430 px a list with chevrons opens a
// section under a back icon. A switch autosaves with a toast, the value
// survives a reload, and an "Importer" row opens the import page.

test.use({ actionTimeout: 10_000 });

const SECTIONS = [
  "Profil",
  "Signature",
  "Réponse automatique",
  "Règles",
  "Apparence",
  "Notifications",
  "Sessions",
];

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
  const phone = size.width <= PHONE_MAX_WIDTH;

  test(`the sections are laid out for ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    await page.goto("/#/settings");
    await expect(
      page.getByRole("heading", { name: "Réglages", level: 1 }),
    ).toBeVisible();
    const nav = page.getByRole("navigation", { name: "Sections" });
    await expect(nav).toBeVisible();

    if (phone) {
      for (const name of SECTIONS) {
        const row = nav.getByRole("button", { name, exact: true });
        await expect(row).toBeVisible();
        expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
          44,
        );
      }
      expect(await smallTargets(page)).toEqual([]);
      await nav.getByRole("button", { name: "Signature", exact: true }).click();
      await expect
        .poll(() => new URL(page.url()).hash)
        .toContain("tab=signature");
      await expect(
        page.getByRole("heading", { name: "Signature", level: 1 }),
      ).toBeVisible();
      const back = page.getByRole("button", { name: "Retour", exact: true });
      expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
        44,
      );
      await back.click();
      await expect(
        page.getByRole("heading", { name: "Réglages", level: 1 }),
      ).toBeVisible();
      await expect(nav).toBeVisible();
    } else {
      expect((await nav.boundingBox())?.width).toBe(220);
      const section = page.getByRole("region", { name: "Profil", exact: true });
      await expect(section).toBeVisible();
      expect((await section.boundingBox())!.x).toBeGreaterThanOrEqual(
        (await nav.boundingBox())!.x + 220,
      );
      await nav.getByRole("button", { name: "Règles", exact: true }).click();
      await expect(
        nav.getByRole("button", { name: "Règles", exact: true }),
      ).toHaveAttribute("aria-current", "page");
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await context.close();
  });

  test(`the Importer row opens the import page at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    await page.goto("/#/settings");
    const row = page
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: "Importer", exact: true });
    await expect(row).toBeVisible();
    if (phone) {
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await row.click();
    await expect.poll(() => new URL(page.url()).hash).toBe("#/import");
    await context.close();
  });
}

test("a switch autosaves with a toast and keeps its value after a reload", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[3]);
  await page.goto("/#/settings?tab=rules");
  const toggle = page.getByRole("switch", { name: /invitations vérifiées/ });
  await expect(toggle).toBeVisible();
  // The switch is disabled (and reads off) until the saved value has loaded.
  await expect(toggle).toBeEnabled();
  const before = await toggle.isChecked();

  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/intake/prefs") && r.request().method() === "PUT",
  );
  await toggle.click();
  await saved;
  await expect(page.getByText("Enregistré.")).toBeVisible({ timeout: 1000 });
  await expect(
    page
      .getByRole("region", { name: "Règles", exact: true })
      .getByText("Enregistré."),
  ).toHaveCount(0);

  await page.reload();
  const again = page.getByRole("switch", { name: /invitations vérifiées/ });
  await expect(again).toBeVisible();
  await expect(again).toBeEnabled();
  expect(await again.isChecked()).toBe(!before);

  // Put the account back as it was.
  const restored = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/intake/prefs") && r.request().method() === "PUT",
  );
  await again.click();
  await restored;
  await context.close();
});
