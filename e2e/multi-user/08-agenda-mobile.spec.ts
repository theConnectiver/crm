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

// The Agenda on a phone (L22 calendar): the super-admin lands on their own
// calendar, the month grid shows its seven days at 390 and 360 px without any
// sideways scroll, and every target is at least 44 px. 1440 px is shot too.

const SHOTS = process.env.AGENDA_SHOTS_DIR;
const ROOT = account("root");
const A = account("a");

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
  // The seeded events sit in December 2026: pin the browser date to that month.
  await context.clock.setFixedTime(new Date("2026-12-07T10:00:00+01:00"));
  return { context, page: await context.newPage() };
}

async function seed(who: { id: string }, title: string, day: string) {
  await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: who.id,
      event: {
        title,
        start: `${day}T10:00:00`,
        duration: "PT1H",
        timeZone: "Europe/Paris",
        calendarIds: { [`${who.id}-cal`]: true },
      },
    }),
  });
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
  test(`the super-admin opens their own calendar at ${width} px`, async ({
    browser,
  }) => {
    const mine = unique("Mon rendez-vous");
    const theirs = unique("Rendez-vous de A");
    await seed(ROOT, mine, "2026-12-03");
    await seed(A, theirs, "2026-12-04");
    const { context, page } = await open(browser, width, height);
    const problems = await watchProblems(page);

    await page.goto("/#/calendar");
    const accountSelect = page.getByLabel("Compte", { exact: true });
    await expect(accountSelect).toHaveValue(ROOT.id);
    await expect(
      page.getByRole("list", { name: /3 décembre 2026/ }).getByText(mine),
    ).toHaveCount(1);
    await expect(page.getByText(theirs)).toHaveCount(0);
    expect(problems).toEqual([]);
    await shot(page, "agenda-month", width);
    await context.close();
  });
}

for (const [width, height] of [
  [390, 844],
  [360, 780],
] as const) {
  test(`the month grid fits ${width} px and its day buttons open the day`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    const problems = await watchProblems(page);
    await page.goto("/#/calendar");
    const grid = page.locator("ol.grid:not([aria-hidden])");
    await expect(grid).toBeVisible();

    const measures = await page.evaluate(() => {
      const root = document.documentElement;
      const cells = [
        ...document.querySelectorAll<HTMLElement>(
          "ol.grid:not([aria-hidden]) > li",
        ),
      ].slice(0, 7);
      const small = [
        ...document.querySelectorAll<HTMLElement>("main button, main a[href]"),
      ]
        .map((el) => [el, el.getBoundingClientRect()] as const)
        .filter(([, r]) => r.width > 0 && (r.width < 44 || r.height < 44))
        .map(
          ([el, r]) =>
            `${el.getAttribute("aria-label") ?? el.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`,
        );
      return {
        pageOverflow: root.scrollWidth - root.clientWidth,
        lastRight: cells[6].getBoundingClientRect().right,
        sameRow:
          cells[0].getBoundingClientRect().top ===
          cells[6].getBoundingClientRect().top,
        small,
      };
    });
    expect(measures.pageOverflow).toBeLessThanOrEqual(0);
    expect(measures.lastRight).toBeLessThanOrEqual(width);
    expect(measures.sameRow).toBe(true);
    expect(measures.small).toEqual([]);

    await page
      .getByRole("button", { name: /^Ouvrir \S+ 3 décembre 2026/ })
      .tap();
    await expect(
      page.getByRole("heading", { level: 2, name: /3 décembre 2026/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await shot(page, "agenda-day", width);

    await page.getByRole("button", { name: "Semaine", exact: true }).tap();
    const buttons = await page
      .getByRole("button", { name: /^Ouvrir / })
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
    expect(buttons).toHaveLength(7);
    for (const r of buttons) {
      expect(r.width).toBeGreaterThanOrEqual(44);
      expect(r.height).toBeGreaterThanOrEqual(44);
    }
    expect(problems).toEqual([]);
    await context.close();
  });
}
