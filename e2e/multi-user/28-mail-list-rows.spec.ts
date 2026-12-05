import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-37: the mail list rows (check box on hover on a wide screen, always on a
// phone), the selection bar only in selection mode, the skeleton while the
// list loads, the error state with "Réessayer" and the empty-folder state.
// At 1440 and 390 px, signed in as the super-admin (French).

const SUBJECT = "Private to root";
const MESSAGES_URL = /\/api\/mail\/accounts\/[^/]+\/messages\?/;
const viewports = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
    hasTouch: viewport.width < 760,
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
  return ctx;
}

const rowBox = (page: Page) =>
  page.getByRole("checkbox", { name: new RegExp(SUBJECT) });
const bar = (page: Page) => page.getByText(/^\d+ sélectionnés?$/);
const skeleton = (page: Page) =>
  page.locator('[data-slot="message-list-skeleton"]');

for (const viewport of viewports) {
  const phone = viewport.width < 760;
  const at = `at ${viewport.width} px`;

  test(`the selection bar shows only while a message is selected ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.goto("/#/mail");
    await expect(rowBox(page)).toBeVisible();
    await expect(bar(page)).toHaveCount(0);

    await rowBox(page).click();
    await expect(page.getByText("1 sélectionné")).toBeVisible();

    await page.getByRole("button", { name: "Tout désélectionner" }).click();
    await expect(bar(page)).toHaveCount(0);
    await ctx.close();
  });

  test(`the row check box ${phone ? "is always shown" : "shows on hover"} ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.goto("/#/mail");
    const label = rowBox(page).locator("xpath=ancestor::label");
    await expect(rowBox(page)).toBeVisible();

    if (phone) {
      await expect(label).toHaveCSS("opacity", "1");
      const box = await label.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);
    } else {
      await expect(label).toHaveCSS("opacity", "0");
      await page
        .getByRole("list", { name: "Messages" })
        .getByRole("listitem")
        .filter({ hasText: SUBJECT })
        .hover();
      await expect(label).toHaveCSS("opacity", "1");
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await ctx.close();
  });

  test(`rows show skeletons while the list loads ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(MESSAGES_URL, async (route) => {
      await gate;
      await route.continue();
    });
    try {
      await page.goto("/#/mail");
      await expect(skeleton(page)).toBeVisible();
    } finally {
      release();
    }
    await expect(rowBox(page)).toBeVisible();
    await expect(skeleton(page)).toHaveCount(0);
    await ctx.close();
  });

  test(`a failing list shows the error state and Réessayer brings the rows back ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.route(MESSAGES_URL, (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: "{}",
      }),
    );
    await page.goto("/#/mail");
    // The app retries a failed query a few times before it gives up.
    await expect(
      page.getByRole("heading", { name: "Impossible de charger les données" }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Ce dossier est vide.")).toHaveCount(0);

    await page.unroute(MESSAGES_URL);
    await page.getByRole("button", { name: "Réessayer" }).click();

    await expect(rowBox(page)).toBeVisible();
    await ctx.close();
  });
}

test("an empty folder shows the empty state, not a selection bar", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, viewports[0]!);
  const page = await ctx.newPage();
  await page.goto("/#/mail");
  await page
    .getByRole("button", { name: /^Corbeille/ })
    .first()
    .click();

  await expect(page.getByText("Ce dossier est vide.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await ctx.close();
});
