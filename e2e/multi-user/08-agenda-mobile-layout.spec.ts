import { expect, test, type Browser } from "@playwright/test";
import { mkdirSync } from "node:fs";
import {
  account,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Agenda layout on a phone, with appointments in an existing calendar of
// the fixture (audit M02, M04, M05, M06): the month grid starts in the upper
// part of the screen and holds its events inside the width, the week shows
// three days with the current day whole, the time zone label is short, and the
// calendar check boxes have a 44 px active zone. Shots: AGENDA_SHOTS_DIR.

const SHOTS = process.env.AGENDA_SHOTS_DIR;
const ROOT = account("root");

const pad = (n: number) => String(n).padStart(2, "0");

/** `YYYY-MM-DD` of the given instant in Europe/Paris (the browser zone of this spec). */
const parisDay = (time: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time));

async function seed(title: string, day: string, hour: number) {
  const response = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: ROOT.id,
      event: {
        title,
        start: `${day}T${pad(hour)}:00:00`,
        duration: "PT1H",
        timeZone: "Europe/Paris",
        calendarIds: { [`${ROOT.id}-cal`]: true },
      },
    }),
  });
  expect(response.ok).toBe(true);
}

async function open(browser: Browser, width: number, height: number) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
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

for (const [width, height] of [
  [390, 844],
  [360, 740],
] as const) {
  test(`the month with appointments and the week fit ${width} px`, async ({
    browser,
  }) => {
    // Today in Europe/Paris, the zone this spec's browser runs in.
    const today = parisDay(Date.now());
    const month = today.slice(0, 7);
    const names = [
      unique("Rendez-vous un"),
      unique("Rendez-vous deux"),
      unique("Rendez-vous trois"),
    ];
    // Each width seeds its own hours: both widths share one calendar, so the same
    // hour twice would stack two events in a day and widen its column.
    const offset = width === 390 ? 0 : 1;
    await seed(names[0], `${month}-03`, 6 + offset);
    await seed(names[1], `${month}-03`, 14 + offset * 2);
    await seed(names[2], today, 9 + offset * 3);
    const { context, page } = await open(browser, width, height);
    const shot = async (name: string) => {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/${width}-${name}.png` });
    };

    await page.goto("/#/calendar");
    await expect(page.getByText(names[0]).first()).toBeVisible();
    const month_ = await page.evaluate(() => {
      const root = document.documentElement;
      const grid = document.querySelector("ol.grid:not([aria-hidden])")!;
      const cells = [...grid.querySelectorAll<HTMLElement>(":scope > li")];
      const right = (el: Element) => el.getBoundingClientRect().right;
      const zone = document.querySelector('[aria-label="Fuseau horaire"]')!;
      return {
        overflow: root.scrollWidth - root.clientWidth,
        gridTop: grid.getBoundingClientRect().top,
        stray: [...grid.querySelectorAll("li li, li button, li a")].filter(
          (el) => right(el) > innerWidth,
        ).length,
        cells: cells.length,
        zoneBelow:
          zone.getBoundingClientRect().top >
          grid.getBoundingClientRect().bottom,
      };
    });
    expect(month_.overflow).toBeLessThanOrEqual(0);
    expect(month_.gridTop).toBeLessThan(height * 0.45);
    expect(month_.stray).toBe(0);
    expect(month_.zoneBelow).toBe(true);
    await shot("agenda-mois");

    await page.getByRole("combobox", { name: "Fuseau horaire" }).tap();
    // allTextContents does not wait: let the list render before reading it.
    await expect(
      page.getByRole("option", { name: /^Paris \(UTC\+[12]\)$/ }),
    ).toBeVisible();
    const options = await page.getByRole("option").allTextContents();
    expect(options.every((label) => label.length <= 32)).toBe(true);
    await page.keyboard.press("Escape");

    const pill = (await page
      .getByRole("group", { name: "Mes agendas" })
      .getByRole("button")
      .first()
      .boundingBox())!;
    expect(pill.height).toBeGreaterThanOrEqual(44);

    await page.getByRole("button", { name: "Semaine", exact: true }).tap();
    const days = page.getByRole("button", { name: /^Ouvrir / });
    await expect(days).toHaveCount(7);
    const rects = await days.evaluateAll((els) =>
      els.map((el) => ({
        left: el.getBoundingClientRect().left,
        right: el.getBoundingClientRect().right,
        current: el.getAttribute("aria-current") === "date",
      })),
    );
    // The first two days hold no overlapping events: a column is a third of the width
    // right of the 48 px hour gutter (a day with overlapping events is wider).
    const scrollerWidth = await days
      .first()
      .evaluate((el) => el.closest(".overflow-x-auto")!.clientWidth);
    const column = (scrollerWidth - 48) / 3;
    expect(Math.abs(rects[1].left - rects[0].left - column)).toBeLessThan(1);
    const current = rects.find((r) => r.current)!;
    expect(current.left).toBeGreaterThanOrEqual(47);
    expect(current.right).toBeLessThanOrEqual(width + 1);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await shot("agenda-semaine");

    // The event editor: French texts, nothing wider than the screen.
    await page.getByRole("button", { name: "Nouvel événement" }).click();
    await expect(
      page.getByRole("dialog", { name: "Nouvel événement" }),
    ).toBeVisible();
    await expect(page.getByLabel("Invités")).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    await shot("agenda-editeur");
    await page.keyboard.press("Escape");

    // Mail list (audit M02): the select-all box keeps a 44 px zone.
    await page.goto("/#/mail");
    const all = page.getByRole("checkbox").first();
    await expect(all).toBeVisible();
    const mailZone = await all.evaluate((el) =>
      el
        .parentElement!.querySelector("[data-checkbox-zone]")!
        .getBoundingClientRect()
        .toJSON(),
    );
    expect(mailZone.width).toBeGreaterThanOrEqual(44);
    expect(mailZone.height).toBeGreaterThanOrEqual(44);
    await shot("courrier-liste");
    await context.close();
  });
}
