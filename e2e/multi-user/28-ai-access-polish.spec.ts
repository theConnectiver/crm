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

// UI-15 (AI access polish) at 360, 390, 430 and 1440 px: a key is created in a
// sheet, its secret is shown once with a copy icon and never logged or stored,
// the choices are segmented controls, each key has a status row, and a failed
// load shows the error state with a retry.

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
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: baseUrl,
  });
  return { context, page: await context.newPage() };
}

const noHorizontalScroll = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );

for (const size of UI_WIDTHS) {
  const phone = size.width <= PHONE_MAX_WIDTH;

  test(`a key is created in a sheet and its secret is shown once at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    const name = `Clé ${size.width}`;
    const consoleLines: string[] = [];
    page.on("console", (message) => consoleLines.push(message.text()));
    await page.goto("/#/ai-access");
    await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
    await expect(page.getByText("Aucune clé.")).toBeVisible();

    await page.getByRole("button", { name: "Nouvelle clé" }).click();
    const sheet = page.locator("[data-slot=drawer-popup]");
    await expect(sheet).toBeVisible();
    await expect(page.getByLabel("Nom", { exact: true })).toBeFocused();
    const box = (await sheet.boundingBox())!;
    if (phone) {
      await expect
        .poll(async () =>
          Math.round((await sheet.boundingBox())!.y + box.height),
        )
        .toBe(size.height);
    } else {
      expect(box.width).toBeLessThanOrEqual(560);
    }
    const create = sheet.getByRole("button", { name: "Créer la clé" });
    await expect(create).toBeDisabled();

    for (const group of ["Droits", "Domaines"]) {
      const radios = sheet
        .getByRole("radiogroup", { name: group })
        .getByRole("radio");
      await expect(radios).toHaveCount(2);
      for (const radio of await radios.all()) {
        const fits = await radio.evaluate(
          (el) => el.scrollWidth <= el.clientWidth,
        );
        expect(fits).toBe(true);
      }
    }
    await sheet.getByRole("radio", { name: "Lecture et écriture" }).click();
    await page.getByLabel("Nom", { exact: true }).fill(name);
    if (phone) expect(await smallTargets(page)).toEqual([]);
    expect(await noHorizontalScroll(page)).toBe(true);
    await expect(create).toBeEnabled();
    await create.click();

    const secret = page.getByTestId("key-secret");
    await expect(secret).toBeVisible();
    const token = (await secret.textContent())!;
    expect(token.length).toBeGreaterThan(8);
    await expect(sheet.getByText("Elle ne sera plus affichée.")).toBeVisible();
    await sheet.getByRole("button", { name: "Copier" }).click();
    await expect(sheet.getByRole("button", { name: "Copié" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      token,
    );
    if (phone) expect(await smallTargets(page)).toEqual([]);

    // The secret is never stored in the browser nor written to the console.
    const stored = await page.evaluate(() =>
      JSON.stringify([
        Object.entries(localStorage),
        Object.entries(sessionStorage),
      ]),
    );
    expect(stored).not.toContain(token);
    expect(consoleLines.join("\n")).not.toContain(token);

    await sheet.getByRole("button", { name: "Fermer" }).click();
    await expect(page.getByTestId("key-secret")).toHaveCount(0);
    const row = page.locator("li", { hasText: name });
    await expect(row.getByText("Jamais utilisée")).toBeVisible();
    const dot = row.locator('[data-slot="status-dot"]');
    expect((await dot.boundingBox())?.width).toBe(8);
    expect(await noHorizontalScroll(page)).toBe(true);
    if (phone) expect(await smallTargets(page)).toEqual([]);

    await page.reload();
    await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
    await expect(page.getByTestId("key-secret")).toHaveCount(0);
    await expect(page.getByText(name)).toBeVisible();

    await page.getByRole("tab", { name: "Journal" }).click();
    const filter = page.getByRole("radiogroup", { name: "Clé" });
    await expect(filter.getByRole("radio", { name: "Toutes" })).toBeVisible();
    await filter.getByRole("radio", { name: name }).click();
    await expect(
      page
        .locator("ul > li", { hasText: name })
        .getByText("Création", { exact: true }),
    ).toBeVisible();
    if (phone) expect(await smallTargets(page)).toEqual([]);

    await page.getByRole("tab", { name: "Clés" }).click();
    await page.getByRole("button", { name: `Révoquer ${name}` }).click();
    await expect(page.getByText("Aucune clé.")).toBeVisible();
    await context.close();
  });

  test(`a failed load shows the error state and retries at ${size.width} px`, async ({
    browser,
  }) => {
    const { context, page } = await openApp(browser, size);
    let failing = true;
    await page.route(/\/api\/admin\/ai-access\/keys(\?|$)/, (route) =>
      failing && route.request().method() === "GET"
        ? route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ statusCode: 500, message: "boom" }),
          })
        : route.continue(),
    );
    await page.goto("/#/ai-access");
    await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();

    const alert = page.locator("main").getByRole("alert");
    await expect(alert).toContainText("Impossible de charger les données");
    await expect(page.locator("body")).not.toContainText("boom");
    const retry = alert.getByRole("button", { name: "Réessayer" });
    expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(
      phone ? 44 : 32,
    );
    expect(await noHorizontalScroll(page)).toBe(true);

    failing = false;
    const reloaded = page.waitForResponse(
      (response) =>
        /\/api\/admin\/ai-access\/keys(\?|$)/.test(response.url()) &&
        response.request().method() === "GET" &&
        response.ok(),
    );
    await retry.click();
    await reloaded;
    await expect(alert).toHaveCount(0);
    await expect(
      page
        .getByText("Aucune clé.")
        .or(page.getByRole("tabpanel").locator("ul > li").first()),
    ).toBeVisible();
    await context.close();
  });
}
