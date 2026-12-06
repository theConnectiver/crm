import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// UI-50: the event form uses the French picker, an all-day switch and Select
// lists (no native date input or select); it is a bottom sheet on a phone. An
// all-day event saved in the Work calendar is stored there as an all-day
// event. Runs at 1440, 430, 390 and 360 px. Needs INT-18 (server) on dev.

const people = actors();
const A = account("a");

type Stored = {
  uid: string;
  allDay: boolean;
  calendarId: string | null;
  start: string;
  end: string;
};

async function signedIn(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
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

for (const [width, height] of [
  [1440, 900],
  [430, 932],
  [390, 844],
  [360, 780],
] as const) {
  test(`an all-day event is saved in the Work calendar from the French form at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await signedIn(browser, { width, height });
    const page = await ctx.newPage();
    const title = unique("Séminaire");
    await page.goto("/#/calendar");
    await page.getByRole("button", { name: "Nouvel événement" }).click();
    const sheet = page.getByRole("dialog", { name: "Nouvel événement" });
    await expect(sheet).toBeVisible();

    // No native date input or select, nothing wider than the screen.
    await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
    await expect(sheet.locator("select")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      ),
    ).toBeLessThanOrEqual(0);

    const start = sheet.getByRole("button", { name: "Début", exact: true });
    const end = sheet.getByRole("button", { name: "Fin", exact: true });
    const zone = sheet.getByRole("combobox", { name: "Fuseau horaire" });
    const calendar = sheet.getByRole("combobox", {
      name: "Agenda",
      exact: true,
    });
    const allDay = sheet.getByRole("switch", { name: "Toute la journée" });
    if (width < 768) {
      // Bottom sheet: full width, glued to the bottom edge, 44 px controls.
      await expect
        .poll(async () => {
          const box = (await sheet.boundingBox())!;
          return Math.round(box.y + box.height);
        })
        .toBe(height);
      expect((await sheet.boundingBox())!.width).toBeGreaterThanOrEqual(
        width - 1,
      );
      for (const control of [start, end, zone, calendar]) {
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(
          44,
        );
      }
      expect(
        (await sheet
          .locator("label", {
            has: page.getByRole("switch", { name: "Toute la journée" }),
          })
          .boundingBox())!.height,
      ).toBeGreaterThanOrEqual(44);
    }

    await sheet.getByLabel("Titre").fill(title);
    await calendar.click();
    await page.getByRole("option", { name: "Work" }).click();
    await allDay.click();
    await expect(zone).toHaveCount(0);
    await start.click();
    await page.getByRole("button", { name: "Demain", exact: true }).click();
    if (width < 768) {
      await page.getByRole("button", { name: "Valider", exact: true }).click();
    } else {
      await start.click();
    }
    // The picker shows a day, French, with no clock.
    await expect(start).toHaveText(/^\d{1,2} \p{L}+\.? \d{4}$/u);

    const saved = page.waitForResponse(
      (r) =>
        r.url().includes("/appointments") && r.request().method() === "POST",
    );
    await sheet.getByRole("button", { name: "Créer l'événement" }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    const created = (await response.json()) as Stored;
    expect(created).toMatchObject({
      allDay: true,
      calendarId: `${A.id}-work`,
    });
    expect(created.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(sheet).toHaveCount(0);

    // Read back from the collection the event was written to.
    const stored = (
      await people.a.get(
        `/api/calendar/accounts/${A.id}/appointments/${encodeURIComponent(created.uid)}`,
      )
    ).json<Stored>();
    expect(stored).toMatchObject({
      allDay: true,
      calendarId: `${A.id}-work`,
      start: created.start,
      end: created.end,
    });
    await ctx.close();
  });
}
