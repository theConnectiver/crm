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

// The Agenda week grid (UI-46): seven equal columns on a computer, three equal
// days on a phone, the grid opening on the current time or on the first event
// of the week, a now line and an all-day row.

const ROOT = account("root");
const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` of today plus `offset` days, in the browser's (machine) zone. */
const dayKey = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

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

const timed = (title: string, day: string, hour: number) => ({
  title,
  start: `${day}T${pad(hour)}:00:00`,
  duration: "PT1H",
  timeZone: "Europe/Paris",
});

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

const openWeek = async (page: Page) => {
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ouvrir / })).toHaveCount(7);
};

const scrollerOf = (page: Page) => page.locator(".overflow-x-auto").last();

test("at 1440 px the week shows seven equal days and four overlapping events with no sideways scroll", async ({
  browser,
}) => {
  const titles = ["Un", "Deux", "Trois", "Quatre"].map((t) =>
    unique(`Chevauchement ${t}`),
  );
  // Sunday of the current week (Monday-first): the phone test reads the first columns
  // of the week and expects them without overlapping events.
  const overlapDay = dayKey((7 - new Date().getDay()) % 7);
  for (const title of titles) await seed(timed(title, overlapDay, 15));
  const { context, page } = await open(browser, 1440, 900);
  await openWeek(page);
  const scroller = scrollerOf(page);

  for (const title of titles) {
    await expect(page.getByText(title).first()).toBeVisible();
  }
  const m = await scroller.evaluate((el) => ({
    overflow: el.scrollWidth - el.clientWidth,
    widths: [...el.querySelectorAll("[data-day]")].map(
      (cell) => cell.getBoundingClientRect().width,
    ),
    firstLeft: el.querySelector("[data-day]")!.getBoundingClientRect().left,
    gutterRight: el.querySelector("ol[aria-hidden]")!.getBoundingClientRect()
      .right,
  }));
  expect(m.overflow).toBeLessThanOrEqual(0);
  expect(m.widths).toHaveLength(7);
  expect(Math.max(...m.widths) - Math.min(...m.widths)).toBeLessThan(1);
  expect(m.firstLeft).toBeGreaterThanOrEqual(m.gutterRight - 1);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await context.close();
});

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [430, 932],
] as const) {
  test(`at ${width} px the week shows three equal days, a now line and an all-day row`, async ({
    browser,
  }) => {
    const holiday = unique("Jour libre");
    await seed({
      title: holiday,
      start: `${dayKey(0)}T00:00:00`,
      duration: "P1D",
      timeZone: null,
      showWithoutTime: true,
    });
    const { context, page } = await open(browser, width, height);
    await openWeek(page);
    const scroller = scrollerOf(page);

    const m = await scroller.evaluate((el) => {
      const days = [...el.querySelectorAll("button[aria-label^='Ouvrir']")];
      return {
        step:
          days[1]!.getBoundingClientRect().left -
          days[0]!.getBoundingClientRect().left,
        column: (el.clientWidth - 48) / 3,
        small: days.filter((d) => {
          const r = d.getBoundingClientRect();
          return r.width < 44 || r.height < 44;
        }).length,
        overflow:
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      };
    });
    expect(Math.abs(m.step - m.column)).toBeLessThan(1);
    expect(m.small).toBe(0);
    expect(m.overflow).toBeLessThanOrEqual(0);
    await expect(page.getByText("Toute la journée").first()).toBeVisible();
    await expect(
      page.locator("[data-all-day-row]").getByText(holiday),
    ).toBeVisible();
    await expect(page.locator("[data-now-line]")).toBeVisible();
    await expect(page.getByText(/All day/)).toHaveCount(0);
    await context.close();
  });
}

test("a week without today opens on its first event", async ({ browser }) => {
  const title = unique("Atelier de l'après-midi");
  await seed(timed(title, dayKey(7), 15));
  const { context, page } = await open(browser, 1440, 900);
  await openWeek(page);
  await page.getByRole("button", { name: "Suivant", exact: true }).click();

  await expect(page.locator("[data-now-line]")).toHaveCount(0);
  const chip = page.getByRole("listitem").filter({ hasText: title }).last();
  await expect(chip).toBeVisible();
  const inside = await chip.evaluate((el) => {
    const frame = el.closest(".overflow-x-auto")!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return r.top >= frame.top && r.bottom <= frame.bottom;
  });
  expect(inside).toBe(true);
  await context.close();
});
