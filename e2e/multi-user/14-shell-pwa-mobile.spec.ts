import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// Mobile shell and installable app (MOB-A: M01, M16, M17, M18, M19, M20): the
// sidebar draws one focus outline (no native one), the safe areas pad the fixed
// bars, no height is in `vh`, the service worker precaches only files the server
// answers, the web package ships no analysis report or missing icon, and no
// dialog trips the style CSP. Measured at 390 and 360 px.
// Screenshots go to MOB_SHOTS_DIR when it is set.

const SHOTS = process.env.MOB_SHOTS_DIR;
const SIZES = [
  [390, 844],
  [360, 780],
] as const;

async function open(
  browser: Browser,
  width: number,
  height: number,
  signedIn = true,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    isMobile: true,
    hasTouch: true,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  if (signedIn) {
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
  }
  return { context, page: await context.newPage() };
}

const shot = async (page: Page, name: string, width: number) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}__${width}.png` });
};

const insets = async (page: Page, i: Record<string, number>) => {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets: i });
};

const outline = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: s.outlineWidth };
  });

for (const [width, height] of SIZES) {
  test(`M01: the tab bar entries and the account button draw one focus outline, never the native one, at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    await page.goto("/#/tasks");
    await expect(page.locator("[data-tab-id=calendar]")).toBeVisible();
    await page.keyboard.press("Tab");
    for (const target of [
      page.locator("[data-tab-id=calendar]"),
      page.locator("[data-tab-id=more]"),
      page.getByRole("button", { name: "Menu du compte" }),
    ]) {
      await target.focus();
      await expect(target).toBeFocused();
      expect(await target.evaluate((el) => el.matches(":focus-visible"))).toBe(
        true,
      );
      expect(await outline(target)).toEqual({ style: "solid", width: "2px" });
    }
    await shot(page, "M01-focus", width);
    await context.close();
  });

  test(`M17: the safe areas pad the bars, the form drawer and the login page at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    await insets(page, { top: 47, bottom: 34, left: 20, right: 20 });
    await page.goto("/#/tasks");
    await expect(page.locator("[data-tab-id=more]")).toBeVisible();
    const top = await page
      .locator("header")
      .first()
      .evaluate((el) => getComputedStyle(el).paddingTop);
    expect(top).toBe("47px");
    const tabBar = await page
      .locator("nav:has([data-tab-id=more])")
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return [s.paddingBottom, s.paddingLeft];
      });
    expect(tabBar).toEqual(["34px", "20px"]);

    await page.getByRole("button", { name: "Nouvelle tâche" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer).toBeVisible();
    expect(
      await drawer.evaluate((el) => getComputedStyle(el).paddingBottom),
    ).toBe("34px");
    await shot(page, "M17-drawer", width);
    await page.keyboard.press("Escape");
    await context.close();

    const anonymous = await open(browser, width, height, false);
    await insets(anonymous.page, { top: 47, bottom: 34, left: 20, right: 20 });
    await anonymous.page.goto("/#/login");
    const form = anonymous.page.locator("form").first();
    await expect(form).toBeVisible();
    // The brand zone carries the top and side insets, the form zone the
    // bottom and side insets: together they pad the page like the old wrapper.
    const pads = (testId: string) =>
      anonymous.page.getByTestId(testId).evaluate((el) => {
        const s = getComputedStyle(el);
        return [s.paddingTop, s.paddingBottom, s.paddingLeft, s.paddingRight];
      });
    const [brandTop, , brandLeft, brandRight] = await pads("login-brand");
    expect([brandTop, brandLeft, brandRight]).toEqual(["47px", "20px", "20px"]);
    const [, formBottom, formLeft, formRight] = await pads("login-form-zone");
    expect([formBottom, formLeft, formRight]).toEqual(["34px", "20px", "20px"]);
    await shot(anonymous.page, "M16-login", width);
    await anonymous.context.close();
  });
}

test("M17 and M19: the page asks for the full screen and every declared icon exists", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390, 844);
  await page.goto("/#/tasks");
  await expect(page.locator("[data-tab-id=more]")).toBeVisible();
  expect(
    await page.locator("meta[name=viewport]").getAttribute("content"),
  ).toContain("viewport-fit=cover");
  expect(
    await page
      .locator('meta[name=theme-color][media="(prefers-color-scheme: light)"]')
      .getAttribute("content"),
  ).toBe("#f6f6fa");
  const icons = await page
    .locator("link[rel=apple-touch-icon]")
    .evaluateAll((links) =>
      links.map((l) => (l as HTMLLinkElement).getAttribute("href") ?? ""),
    );
  expect(icons.length).toBeGreaterThan(0);
  for (const href of icons) {
    const answer = await page.request.get(new URL(href, baseUrl).toString());
    expect(answer.status(), href).toBe(200);
  }

  const manifest = await (
    await page.request.get(new URL("/manifest.json", baseUrl).toString())
  ).json();
  expect(manifest).toMatchObject({
    theme_color: "#fafafa",
    background_color: "#fafafa",
    scope: "./",
    id: "./",
    lang: "fr",
    display: "standalone",
  });
  expect(manifest).not.toHaveProperty("orientation");
  const analysis = await page.request.get(
    new URL("/stats.html", baseUrl).toString(),
  );
  expect(analysis.status()).toBe(404);
  await context.close();
});

test("M18: the service worker precaches only files the server answers and has no page fallback", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390, 844);
  const worker = await page.request.get(new URL("/sw.js", baseUrl).toString());
  expect(worker.status()).toBe(200);
  const source = await worker.text();
  // Workbox itself carries the string "index.html" (its directoryIndex
  // default), so assert on the precache manifest, not on the source text.
  expect(source).not.toContain("NavigationRoute");
  const urls = [...source.matchAll(/"?\burl"?\s*:\s*"([^"]+)"/g)].map(
    (m) => m[1],
  );
  expect(urls.length).toBeGreaterThan(0);
  for (const url of urls) {
    expect(url, "no page in the precache manifest").not.toMatch(
      /(^|\/)index\.html$|\.html?$/,
    );
  }
  for (const url of urls) {
    const answer = await page.request.get(new URL(url, baseUrl).toString());
    expect(answer.status(), url).toBe(200);
  }
  await context.close();
});

test("M16: no height of the shell, the login page or the ready screen is in vh", () => {
  for (const file of [
    "src/components/atomic-crm/layout/Layout.tsx",
    "src/components/atomic-crm/layout/Sidebar.tsx",
    "src/components/atomic-crm/login/LoginPage.tsx",
    "src/components/admin/ready.tsx",
  ]) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(
      /(?<![\w-])(?:min-|max-)?h-screen/,
    );
  }
});

for (const [width, height] of SIZES) {
  test(`M20: opening and closing the sheets and the palette raises no style CSP violation at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    const violations: string[] = [];
    page.on(
      "console",
      (m) =>
        /Content Security Policy|inline style/i.test(m.text()) &&
        violations.push(m.text()),
    );
    await page.addInitScript(() =>
      document.addEventListener("securitypolicyviolation", (e) =>
        console.error(
          `Content Security Policy: ${e.violatedDirective} ${e.sourceFile}:${e.lineNumber}`,
        ),
      ),
    );
    await page.goto("/#/tasks");
    await page.getByRole("button", { name: "Nouvelle tâche" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goto("/#/tags");
    await page.getByRole("button", { name: "Nouvelle étiquette" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Rechercher", exact: true }).click();
    await expect(
      page.getByRole("combobox", { name: "Rechercher" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    expect(violations).toEqual([]);
    await context.close();
  });
}
