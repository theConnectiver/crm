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

// HUB-12: Réglages offers a second switch, "Ajouter automatiquement les
// rendez-vous détectés" (on by default), next to the invitation switch, at the
// four widths. It autosaves and keeps its value after a reload. The undo
// route answers 404 for an id the account does not own.

test.use({ actionTimeout: 10_000 });

const SWITCH = /rendez-vous détectés/;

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
  test(`the appointment switch is a 44 px row with no overflow at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    await page.goto("/#/settings?tab=rules");
    const toggle = page.getByRole("switch", { name: SWITCH });
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeEnabled();
    const row = page.locator("label", { has: toggle });
    expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    if (size.width <= PHONE_MAX_WIDTH) {
      expect(await smallTargets(page)).toEqual([]);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await context.close();
  });
}

test("the appointment switch autosaves with a toast and keeps its value after a reload", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[3]);
  await page.goto("/#/settings?tab=rules");
  const toggle = page.getByRole("switch", { name: SWITCH });
  await expect(toggle).toBeEnabled();
  const before = await toggle.isChecked();

  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/intake/prefs") && r.request().method() === "PUT",
  );
  await toggle.click();
  const response = await saved;
  expect(JSON.parse(response.request().postData() ?? "{}")).toMatchObject({
    autoAppointments: !before,
  });
  await expect(page.getByText("Enregistré.")).toBeVisible();

  await page.reload();
  const again = page.getByRole("switch", { name: SWITCH });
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

test("the undo route answers 404 for an id the account does not own", async ({
  browser,
}) => {
  const { context, page } = await openApp(browser, UI_WIDTHS[3]);
  await page.goto("/#/settings?tab=rules");
  const status = await page.evaluate(
    async () =>
      (await fetch("/api/intake/999999/undo", { method: "POST" })).status,
  );
  expect(status).toBe(404);
  await context.close();
});
