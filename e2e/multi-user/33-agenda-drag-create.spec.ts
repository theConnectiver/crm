import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// Agenda drag to create and month drag (UI-49): dragging over an empty range of
// the week grid opens the event form on that range; dragging an event to
// another day of the month moves it. A mouse drags after a few pixels, a finger
// after a long press. Persistence is read from the appointments API (the
// fixture splits the CalDAV store that the API writes from the JMAP store that
// the grid lists, so a reload would show the old state).

const ROOT = account("root");
const root = actors().root;
const pad = (n: number) => String(n).padStart(2, "0");
/** Today in UTC: the browsers of this spec run in UTC. */
const DAY = new Date().toISOString().slice(0, 10);
const NEXT = new Date(Date.parse(`${DAY}T00:00:00Z`) + 86_400_000)
  .toISOString()
  .slice(0, 10);
const at = (day: string, hour: number, minute = 0) =>
  `${day}T${pad(hour)}:${pad(minute)}:00Z`;
const HOUR_PX = 48;
/** The day `ahead` days from today: far enough that no other spec seeds it, while today carries the events of every earlier spec and a crowded day grid has no empty spot to press. */
const daysAhead = (ahead: number) =>
  new Date(Date.parse(`${DAY}T00:00:00Z`) + ahead * 86_400_000)
    .toISOString()
    .slice(0, 10);
/** The given date of the month `ahead` months from now: a day no other test or spec seeds, since the fixture never forgets a seeded event. */
const dayAhead = (ahead: number, date: number) => {
  const now = new Date(`${DAY}T00:00:00Z`);
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + ahead, date),
  )
    .toISOString()
    .slice(0, 10);
};

type Appointment = { uid: string; start: string; end: string };
const base = `/api/calendar/accounts/${ROOT.id}/appointments`;
const created: string[] = [];
/** Events placed in the fixture calendar, removed after each test: the fixture keeps them otherwise and they crowd the shared day. */
const seededIds: string[] = [];

const read = async (uid: string) =>
  (await root.get(`${base}/${encodeURIComponent(uid)}`)).json<Appointment>();

/** A CRM appointment (10:00-11:00 UTC today) that the Agenda lists: the fixture's JMAP store gets the same event, with the same uid. */
async function seedAppointment(title: string, day = DAY): Promise<string> {
  const answer = await root.post(base, {
    title,
    start: at(day, 10),
    end: at(day, 11),
    participants: [],
  });
  expect(answer.status).toBe(201);
  const { uid } = answer.json<Appointment>();
  created.push(uid);
  const seeded = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: ROOT.id,
      event: {
        uid,
        title,
        start: `${day}T10:00:00`,
        duration: "PT1H",
        timeZone: "UTC",
        calendarIds: { [`${ROOT.id}-cal`]: true },
      },
    }),
  });
  expect(seeded.ok).toBe(true);
  seededIds.push(((await seeded.json()) as { id: string }).id);
  return uid;
}

// Each test leaves nothing behind, even when it fails halfway.
test.afterEach(async () => {
  for (const uid of created.splice(0)) {
    await root.post(`${base}/${encodeURIComponent(uid)}/cancel`, {});
  }
  for (const id of seededIds.splice(0)) {
    const unseeded = await fetch(`${fixtureUrl}/__fixture/unseed-event`, {
      method: "POST",
      body: JSON.stringify({ account: ROOT.id, id }),
    });
    expect(unseeded.ok).toBe(true);
  }
});

async function open(
  browser: Browser,
  width: number,
  height: number,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    timezoneId: "UTC",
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

const eventItem = (page: Page, title: string) =>
  page
    .getByRole("button", { name: `Détails : ${title}` })
    .locator("xpath=ancestor::li[1]");

/** Scrolls the hour grid so that 11:00 is at its top, and returns the centre x and the top of today's column. */
async function gridColumn(page: Page, day = DAY) {
  await page.waitForLoadState("networkidle");
  const column = page.locator(`[data-day-col="${day}"]`);
  await expect(column).toBeVisible();
  await column.evaluate((el) => {
    const scroller = el.closest(".overflow-y-auto") as HTMLElement;
    scroller.scrollTop = 11 * 48;
  });
  const box = (await column.boundingBox())!;
  return { x: box.x + box.width / 2, top: box.y };
}

/** The new-event form, filled with a title and saved; returns the created appointment. */
async function saveForm(page: Page, title: string): Promise<Appointment> {
  const sheet = page.getByRole("dialog", { name: "Nouvel événement" });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Titre").fill(title);
  const saved = page.waitForResponse(
    (r) => r.url().includes("/appointments") && r.request().method() === "POST",
  );
  await sheet.getByRole("button", { name: "Créer l'événement" }).click();
  const response = await saved;
  expect(response.status()).toBe(201);
  const appointment = (await response.json()) as Appointment;
  created.push(appointment.uid);
  return appointment;
}

test("a mouse drag over an empty range of the week opens the form on that range (1440 px)", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  const { x, top } = await gridColumn(page);
  const y = (hour: number, minute = 0) =>
    top + ((hour * 60 + minute) / 60) * HOUR_PX + 1;

  await page.mouse.move(x, y(15));
  await page.mouse.down();
  await page.mouse.move(x, y(16, 30), { steps: 8 });
  await expect(page.locator("[data-drag-ghost]")).toHaveText("15:00 - 16:30");
  await page.mouse.up();

  const title = unique("Atelier glissé");
  const appointment = await saveForm(page, title);
  const stored = await read(appointment.uid);
  expect(stored.start).toBe(at(DAY, 15));
  expect(stored.end).toBe(at(DAY, 16, 30));
  expect(await page.locator("body").innerText()).not.toMatch(
    /\b(New event|Create the event)\b/,
  );
  await context.close();
});

test("a mouse drag moves an event to another day of the month and Annuler puts it back (1440 px)", async ({
  browser,
}) => {
  const title = unique("Revue mensuelle");
  const uid = await seedAppointment(title);
  // Tall enough for the whole month grid: the rows grow with the events other
  // specs left on the shared days, and the drop target must stay on screen.
  const { context, page } = await open(browser, 1440, 2400);
  await page.goto("/#/calendar");
  const chip = eventItem(page, title);
  await chip.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const from = (await chip.boundingBox())!;
  const target = (await page
    .locator(`[data-month-day="${NEXT}"]`)
    .boundingBox())!;

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    { steps: 8 },
  );
  await expect(page.locator(`[data-month-day="${NEXT}"]`)).toHaveAttribute(
    "data-drop-over",
    "",
  );
  await page.mouse.up();

  await expect(page.getByText(`Événement déplacé : ${title}`)).toBeVisible();
  await expect.poll(async () => (await read(uid)).start).toBe(at(NEXT, 10));
  expect((await read(uid)).end).toBe(at(NEXT, 11));

  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect.poll(async () => (await read(uid)).start).toBe(at(DAY, 10));
  expect((await read(uid)).end).toBe(at(DAY, 11));
  await context.close();
});

for (const [width, height, ahead] of [
  [360, 780, 2],
  [390, 844, 3],
  [430, 932, 4],
] as const) {
  // One empty day per viewport, found by paging forward from today.
  const emptyDay = 20 + ahead;
  const emptyDate = daysAhead(emptyDay);
  test(`at ${width} px a long press then a drag over an empty range opens the form, with no sideways scroll`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width, height);
    await page.goto("/#/calendar");
    await page.getByRole("button", { name: "Jour", exact: true }).click();
    for (let i = 0; i < emptyDay; i += 1) {
      await page.getByRole("button", { name: "Suivant", exact: true }).click();
    }
    const { x, top } = await gridColumn(page, emptyDate);
    const y = (hour: number, minute = 0) =>
      top + ((hour * 60 + minute) / 60) * HOUR_PX + 1;
    const cdp = await context.newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      at_y: number,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: at_y }],
      });

    await touch("touchStart", y(15));
    await expect(page.locator("[data-drag-ghost]")).toBeVisible();
    for (const step of [0.25, 0.5, 0.75, 1]) {
      await touch("touchMove", y(15) + step * 72);
    }
    await touch("touchEnd", y(15) + 72);

    const appointment = await saveForm(page, unique("Atelier tactile"));
    const stored = await read(appointment.uid);
    expect(stored.start).toBe(at(emptyDate, 15));
    expect(stored.end).toBe(at(emptyDate, 16, 30));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await context.close();
  });

  test(`at ${width} px a long press on a day then a drag moves its event to the next day, with 44 px cells`, async ({
    browser,
  }) => {
    const title = unique("Revue tactile mois");
    const source = dayAhead(ahead, 15);
    const next = dayAhead(ahead, 16);
    const uid = await seedAppointment(title, source);
    const { context, page } = await open(browser, width, height);
    await page.goto("/#/calendar");
    const today = page.locator(`[data-month-day="${source}"]`);
    const dayCell = page.locator(`[data-month-day="${next}"]`);
    const own = (cell: typeof today) =>
      cell.getByRole("button", { name: `Détails : ${title}` });
    for (let i = 0; i < ahead; i += 1) {
      await page.getByRole("button", { name: "Suivant", exact: true }).click();
    }
    await expect(today).toBeVisible();
    await expect(own(today)).toHaveCount(1);
    await today.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const from = (await today.boundingBox())!;
    const target = (await dayCell.boundingBox())!;
    expect(from.width).toBeGreaterThanOrEqual(44);
    expect(from.height).toBeGreaterThanOrEqual(44);
    const cdp = await context.newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      point: { x: number; y: number },
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [point],
      });
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const end = {
      x: target.x + target.width / 2,
      y: target.y + target.height / 2,
    };

    await touch("touchStart", start);
    await expect(page.locator("[data-drop-over]")).toHaveCount(1);
    for (const step of [0.25, 0.5, 0.75, 1]) {
      await touch("touchMove", {
        x: start.x + (end.x - start.x) * step,
        y: start.y + (end.y - start.y) * step,
      });
    }
    await touch("touchEnd", end);

    await expect(page.getByText(`Événement déplacé : ${title}`)).toBeVisible();
    await expect.poll(async () => (await read(uid)).start).toBe(at(next, 10));
    await expect(own(today)).toHaveCount(0);
    await expect(own(dayCell)).toHaveCount(1);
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
