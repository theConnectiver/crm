import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-38: the chrome of the Messagerie screen. On a phone (360, 390 and 430 px)
// the header is one line, the first message starts 200 px or less from the
// top, the mailbox and the folders open from a drawer icon, the compose button
// is single and floats above the tab bar, and nothing scrolls sideways. At
// 1440 px the folders are 224 px wide and fold away with the same icon, the
// list is 340 px or more, the reading pane 440 px or more, and compose is
// still single.

const phones = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
];
const TAB_BAR = 56;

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

const firstMessage = (page: Page) =>
  page.getByRole("list", { name: "Messages" }).getByRole("listitem").first();
const composeButtons = (page: Page) =>
  page.getByRole("button", { name: "Nouveau message" });
const foldersToggle = (page: Page) =>
  page.getByRole("button", { name: /^Boîtes et dossiers/ });
const foldersPane = (page: Page) =>
  page.getByRole("navigation", { name: "Boîtes et dossiers" });
const widthOf = (locator: ReturnType<Page["locator"]>) =>
  locator.evaluate((el) => el.getBoundingClientRect().width);

for (const viewport of phones) {
  test(`the mail chrome is one line with a drawer and one floating compose at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.goto("/#/mail");
    await expect(firstMessage(page)).toBeVisible();
    await page.waitForLoadState("networkidle");

    // The first message starts high on the screen.
    expect((await firstMessage(page).boundingBox())!.y).toBeLessThanOrEqual(
      200,
    );

    // One compose button, floating inside the screen above the tab bar; the
    // top bar no longer carries a second one.
    await expect(composeButtons(page)).toHaveCount(1);
    await expect(
      page.getByRole("link", { name: "Nouveau message" }),
    ).toHaveCount(0);
    const fab = (await composeButtons(page).boundingBox())!;
    expect(fab.width).toBeGreaterThanOrEqual(44);
    expect(fab.height).toBeGreaterThanOrEqual(44);
    expect(fab.x + fab.width).toBeLessThanOrEqual(viewport.width);
    expect(fab.y + fab.height).toBeLessThanOrEqual(viewport.height - TAB_BAR);

    // Every control of the header is at least 44 px, and nothing scrolls sideways.
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          "main button[data-action], main select[data-action], main input[type=search]",
        ),
      ]
        .filter((el) => {
          const box = el.getBoundingClientRect();
          return (
            box.width > 0 &&
            (Math.round(box.width) < 44 || Math.round(box.height) < 44)
          );
        })
        .map((el) => el.getAttribute("aria-label") ?? el.tagName),
    );
    expect(small).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // Mailboxes and folders open from the drawer icon; a pick closes it.
    await expect(foldersPane(page)).toHaveCount(0);
    await foldersToggle(page).click();
    const drawer = page.getByRole("dialog", { name: "Boîtes et dossiers" });
    await expect(drawer).toBeVisible();
    // The drawer holds the account tree: the unified entry and each mailbox.
    await expect(
      drawer.getByRole("button", { name: /^Toutes les boîtes de réception/ }),
    ).toBeVisible();
    await expect(
      drawer
        .getByRole("button", { name: /^(Replier|Déplier) la boîte / })
        .first(),
    ).toBeVisible();
    await drawer
      .getByRole("button", { name: /^Réception/ })
      .first()
      .click();
    await expect(drawer).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Réception", level: 2 }),
    ).toBeVisible();
    await ctx.close();
  });
}

test("the mail panes keep 224, 340 and 440 px, the folders fold with one icon and compose is single at 1440 px", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Hello</p></body>",
    }),
  );
  await page.goto("/#/mail");
  await expect(firstMessage(page)).toBeVisible();

  // One compose button, in the list header; the top bar carries none.
  await expect(composeButtons(page)).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Nouveau message" })).toHaveCount(
    0,
  );

  // Folders 224 px, list 340 px or more, reading pane 440 px or more.
  await expect(foldersPane(page)).toBeVisible();
  expect(
    await foldersPane(page).evaluate(
      (el) => el.parentElement!.getBoundingClientRect().width,
    ),
  ).toBe(224);
  const list = page.getByRole("region", { name: "Messages" });
  await page.getByRole("button", { name: "Private to root" }).click();
  const reader = page.getByRole("region", { name: "Détail du message" });
  await expect(reader).toBeVisible();
  const narrowList = await widthOf(list);
  expect(narrowList).toBeGreaterThanOrEqual(340);
  expect(await widthOf(reader)).toBeGreaterThanOrEqual(440);

  // One icon folds the folders to an icon rail and brings them back; the list
  // keeps its width and the reading pane takes the room.
  const readerWidth = await widthOf(reader);
  await foldersToggle(page).click();
  await expect(foldersPane(page)).toHaveCount(0);
  await expect.poll(() => widthOf(reader)).toBeGreaterThan(readerWidth);
  await foldersToggle(page).click();
  await expect(foldersPane(page)).toBeVisible();

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await ctx.close();
});
