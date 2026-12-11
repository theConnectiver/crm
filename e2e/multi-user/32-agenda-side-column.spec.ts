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

// The Agenda side column and header (UI-51): mini-month, coloured calendar
// pills, one native account select, the invitation counter, and the error state with
// "Réessayer", at 1440 and at 360, 390 and 430 px.

const ROOT = account("root");
const A = account("a");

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

/** The mini-month chip name: "Aller au 12 décembre". */
const goTo = (key: string) =>
  `Aller au ${Number(key.slice(8))} ${new Intl.DateTimeFormat("fr-FR", {
    month: "long",
    timeZone: "UTC",
  }).format(Date.parse(`${key}T00:00:00Z`))}`;

/** The full French date the day-view title uses. */
const fullFrench = (key: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(Date.parse(`${key}T00:00:00Z`));

async function seedInvitation(title: string): Promise<void> {
  const response = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: ROOT.id,
      event: {
        title,
        start: `${today()}T09:00:00`,
        duration: "PT1H",
        timeZone: "Europe/Paris",
        calendarIds: { [`${ROOT.id}-cal`]: true },
        participants: {
          o: { name: "Olga", email: A.email, roles: { owner: true } },
          p1: {
            email: ROOT.email,
            roles: { attendee: true },
            participationStatus: "needs-action",
          },
        },
      },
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

const noSideScroll = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );

test("the side column has a mini-month, coloured pills and one native account select", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");

  const aside = page.getByRole("complementary", {
    name: "Agendas et invitations",
  });
  const pills = aside
    .getByRole("group", { name: "Mes agendas" })
    .getByRole("button");
  await expect(pills.first()).toBeVisible();
  await expect(pills.first()).toHaveAttribute("aria-pressed", "true");
  expect((await pills.allInnerTexts()).join(" ")).not.toContain("@");
  await expect(page.locator("select")).toHaveCount(1);
  await expect(aside.getByLabel("Compte", { exact: true })).toHaveValue(
    ROOT.id,
  );
  await expect(aside.getByRole("checkbox")).toHaveCount(0);

  await pills.first().click();
  await expect(pills.first()).toHaveAttribute("aria-pressed", "false");
  await pills.first().click();

  await page.getByRole("button", { name: "Jour", exact: true }).click();
  await aside.getByRole("button", { name: goTo(today()), exact: true }).click();
  await expect(
    page.getByRole("heading", { name: fullFrench(today()) }),
  ).toBeVisible();

  await aside.getByRole("combobox", { name: "Fuseau horaire" }).click();
  await expect(
    page.getByRole("option", { name: /^Paris \(UTC\+[12]\)$/ }),
  ).toBeVisible();
  await context.close();
});

test("the header counts the pending invitations and leads to the panel", async ({
  browser,
}) => {
  await seedInvitation(unique("Compteur"));
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");

  const counter = page.getByRole("button", {
    name: /^\d+ invitations? en attente$/,
  });
  await expect(counter).toBeVisible();
  await counter.click();
  await expect(
    page.getByRole("region", { name: "Invitations en attente" }),
  ).toBeInViewport();
  await context.close();
});

for (const width of [360, 390, 430]) {
  test(`at ${width} px the side column and header targets are 44 px and nothing scrolls sideways`, async ({
    browser,
  }) => {
    await seedInvitation(unique("Cible UI-51"));
    const { context, page } = await open(browser, width, 800);
    await page.goto("/#/calendar");
    await expect(
      page
        .getByRole("group", { name: "Mes agendas" })
        .getByRole("button")
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^\d+ invitations? en attente$/ }),
    ).toBeVisible();

    const small = await page.evaluate(() => {
      const header = document.querySelector(
        'h2[aria-live="polite"]',
      )!.parentElement!;
      const aside = document.querySelector("aside")!;
      return [
        ...header.querySelectorAll<HTMLElement>("button"),
        ...aside.querySelectorAll<HTMLElement>(
          "button, select, [role='combobox']",
        ),
      ]
        .filter((el) => el.getBoundingClientRect().width > 0)
        .map((el) => ({
          name: el.getAttribute("aria-label") ?? el.textContent,
          w: el.getBoundingClientRect().width,
          h: el.getBoundingClientRect().height,
        }))
        .filter(({ w, h }) => w < 44 || h < 44)
        .map(({ name, w, h }) => `${name} ${Math.round(w)}x${Math.round(h)}`);
    });
    expect(small).toEqual([]);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await context.close();
  });
}

test("a failed load shows the error state and Réessayer reloads the agenda", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390, 800);
  let failing = true;
  await page.route(/\/api\/calendar\/accounts\/[^/]+\/events(\?|$)/, (route) =>
    failing
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ statusCode: 500, message: "boom" }),
        })
      : route.continue(),
  );
  await page.goto("/#/calendar");

  const alert = page.locator("main").getByRole("alert");
  await expect(alert).toContainText("Impossible de charger les données");
  await expect(page.locator("body")).not.toContainText("boom");
  const retry = alert.getByRole("button", { name: "Réessayer" });
  expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

  failing = false;
  await retry.click();
  await expect(alert).toHaveCount(0);
  await expect(
    page
      .getByRole("group", { name: "Mes agendas" })
      .getByRole("button")
      .first(),
  ).toBeVisible();
  await context.close();
});
