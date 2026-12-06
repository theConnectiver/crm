import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { mkdirSync } from "node:fs";
import {
  account,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// Shell and Agenda fixes (AUDIT shell-agenda): the skip link keeps the route,
// each screen names the document, the palette field has a name and gives the
// focus back, and the week view keeps overlapping titles readable at 390 and
// 360 px (a computer shows the seven days equal instead). Screenshots go to SHELL_AGENDA_SHOTS_DIR when it is set.

const SHOTS = process.env.SHELL_AGENDA_SHOTS_DIR;
const ROOT = account("root");

const watchProblems = async (p: Page) => {
  const problems: string[] = [];
  p.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  p.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  p.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await p.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  return problems;
};

async function open(
  browser: Browser,
  width: number,
  height: number,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    ...(width < 768 ? { isMobile: true, hasTouch: true } : {}),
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
  return { context, page: await context.newPage() };
}

const shot = async (page: Page, name: string, width: number) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/after__${name}__${width}.png` });
};

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [360, 780],
] as const) {
  test(`the skip link keeps the route and the screen names the document at ${width} px`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    const problems = await watchProblems(page);

    await page.goto("/#/calendar");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle("Agenda · COSMO CRM");

    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Aller au contenu" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");

    expect(new URL(page.url()).hash).toBe("#/calendar");
    await expect(page.locator("#main-content")).toBeFocused();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("Page introuvable")).toHaveCount(0);

    await page.goto("/#/settings");
    await expect(page).toHaveTitle("Réglages · COSMO CRM");
    await page.goto("/#/");
    await expect(page).toHaveTitle("Accueil · COSMO CRM");
    await shot(page, "accueil", width);
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("the palette field has a name and the focus comes back on Escape", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 1440, 900);
  const problems = await watchProblems(page);
  await page.goto("/#/tasks");
  const opener = page.getByRole("button", { name: "Rechercher", exact: true });
  await expect(opener).toBeVisible();
  await opener.focus();
  await page.keyboard.press("Enter");

  const field = page.getByRole("combobox", { name: "Rechercher", exact: true });
  await expect(field).toBeVisible();
  await shot(page, "palette", 1440);
  await page.keyboard.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(problems).toEqual([]);
  await context.close();
});

for (const [width, height] of [
  [1440, 900],
  [768, 1024],
  [390, 844],
  [360, 780],
] as const) {
  test(`overlapping events keep a readable title in the week view at ${width} px`, async ({
    browser,
  }) => {
    const titles = [
      "Point hebdomadaire",
      "Déjeuner avec Claire",
      "Atelier produit",
    ].map((t) => unique(t));
    for (const title of titles) {
      await fetch(`${fixtureUrl}/__fixture/seed-event`, {
        method: "POST",
        body: JSON.stringify({
          account: ROOT.id,
          event: {
            title,
            start: "2026-12-03T09:00:00",
            duration: "PT2H",
            timeZone: "Europe/Paris",
            calendarIds: { [`${ROOT.id}-cal`]: true },
          },
        }),
      });
    }
    const { context, page } = await open(browser, width, height);
    const problems = await watchProblems(page);
    await page.goto("/#/calendar");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await shot(page, "agenda-mois", width);
    await page
      .getByRole("button", {
        name: /^Ouvrir \S+ 3 décembre 2026, \d+ événements?$/,
      })
      .first()
      .click();
    await page.getByRole("button", { name: "Semaine", exact: true }).click();

    for (const title of titles) {
      const chip = page.getByRole("listitem").filter({ hasText: title }).last();
      await expect(chip).toBeVisible();
      const m = await chip.evaluate((el) => ({
        width: el.getBoundingClientRect().width,
        clipped: el.scrollHeight > el.clientHeight,
      }));
      // A computer shows the seven days equal, so overlapping chips are narrow
      // (the title is in their tooltip); a phone gives each one room to read.
      if (width < 768) {
        expect(m.width).toBeGreaterThanOrEqual(100);
        expect(m.clipped).toBe(false);
      }
    }
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await page
      .getByRole("listitem")
      .filter({ hasText: titles[0] })
      .last()
      .scrollIntoViewIfNeeded();
    await shot(page, "agenda-semaine", width);
    expect(problems).toEqual([]);
    await context.close();
  });
}
