import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  account,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Agenda event detail (UI-47): a tap on an event opens a sheet (side sheet
// on a computer, bottom sheet on a phone) with the time, the event's own zone,
// edit and delete; delete offers "Annuler".

const ROOT = account("root");

/**
 * `YYYY-MM-DD` of today in Europe/Paris, the zone every page of this spec runs
 * in. The runner's own zone would put "today" on another day between 22:00 and
 * 24:00 UTC.
 */
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

async function seed(event: Record<string, unknown>) {
  const response = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: ROOT.id,
      event: { calendarIds: { [`${ROOT.id}-cal`]: true }, ...event },
    }),
  });
  expect(response.ok).toBe(true);
}

async function open(
  browser: Browser,
  width: number,
  height: number,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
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

const sheetOf = (page: Page) => page.locator("[data-slot=drawer-popup]");
const detailsButton = (page: Page, title: string) =>
  page.getByRole("button", { name: `Détails : ${title}` });

test("at 1440 px a month event opens a bounded side sheet with its time, edit and delete", async ({
  browser,
}) => {
  const title = unique("Revue budget");
  await seed({
    title,
    start: `${today()}T10:00:00`,
    duration: "PT1H",
    timeZone: "Europe/Paris",
  });
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");

  await detailsButton(page, title).click();

  const sheet = sheetOf(page);
  await expect(sheet.getByText(title)).toBeVisible();
  await expect(sheet.getByText("10:00 - 11:00")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Modifier" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Supprimer" })).toBeVisible();
  const box = (await sheet.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(560);
  expect(Math.round(box.x + box.width)).toBe(1440);
  await context.close();
});

test("delete hides the event at once and Annuler brings it back", async ({
  browser,
}) => {
  const title = unique("Suppression agenda-event-detail");
  await seed({
    title,
    start: `${today()}T11:00:00`,
    duration: "PT1H",
    timeZone: "Europe/Paris",
  });
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");
  await detailsButton(page, title).click();

  await sheetOf(page).getByRole("button", { name: "Supprimer" }).click();

  await expect(page.getByText(`Événement supprimé : ${title}`)).toBeVisible();
  await expect(detailsButton(page, title)).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(detailsButton(page, title)).toHaveCount(1);
  await context.close();
});

for (const width of [360, 390, 430]) {
  test(`at ${width} px a day event opens a bottom sheet with 44 px targets and no sideways scroll`, async ({
    browser,
  }) => {
    const title = unique("Rendez-vous mobile");
    await seed({
      title,
      start: `${today()}T10:00:00`,
      duration: "PT1H",
      timeZone: "Europe/Paris",
    });
    const height = 800;
    const { context, page } = await open(browser, width, height);
    await page.goto("/#/calendar");
    await page.getByRole("button", { name: "Jour", exact: true }).click();
    const event = detailsButton(page, title);
    expect((await event.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await event.click();

    const sheet = sheetOf(page);
    await expect(sheet.getByText(title)).toBeVisible();
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box ? Math.round(box.y + box.height) : -1;
      })
      .toBe(height);
    const box = (await sheet.boundingBox())!;
    expect(Math.round(box.x)).toBe(0);
    expect(Math.round(box.width)).toBe(width);
    expect(box.y).toBeGreaterThan(0);
    for (const target of await sheet.getByRole("button").all()) {
      const targetBox = (await target.boundingBox())!;
      expect(targetBox.height).toBeGreaterThanOrEqual(44);
      expect(targetBox.width).toBeGreaterThanOrEqual(44);
    }
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("an event created in New York shows its own zone and the viewer's time", async ({
  browser,
}) => {
  const title = unique("Appel New York");
  await seed({
    title,
    start: `${today()}T09:00:00`,
    duration: "PT1H",
    timeZone: "America/New_York",
  });
  const { context, page } = await open(browser, 390, 800);
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Jour", exact: true }).click();

  await detailsButton(page, title).click();

  await expect(
    sheetOf(page).getByText(/^09:00 New York \(\d{2}:\d{2} votre heure\)$/),
  ).toBeVisible();
  await context.close();
});
