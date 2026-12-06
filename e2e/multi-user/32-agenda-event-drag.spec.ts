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

// Agenda drag to move and resize (UI-48): in the week grid a mouse drags an
// event to another slot or resizes it from its bottom edge; on a phone a long
// press starts the drag. Each change is saved at once; "Annuler" restores it.

const ROOT = account("root");
const root = actors().root;
const pad = (n: number) => String(n).padStart(2, "0");
/** Today in UTC: the browsers of this spec run in UTC. */
const DAY = new Date().toISOString().slice(0, 10);
const at = (hour: number) => `${DAY}T${pad(hour)}:00:00Z`;

type Appointment = { uid: string; start: string; end: string };
const base = `/api/calendar/accounts/${ROOT.id}/appointments`;
const created: string[] = [];
/** Events placed in the fixture calendar, removed after each test: the fixture keeps them otherwise and they crowd the shared day. */
const seededIds: string[] = [];

const read = async (uid: string) =>
  (await root.get(`${base}/${encodeURIComponent(uid)}`)).json<Appointment>();

/** A CRM appointment (10:00-11:00 UTC) that the Agenda lists: the fixture's JMAP store gets the same event, with the same uid. */
async function seedAppointment(title: string): Promise<string> {
  const answer = await root.post(base, {
    title,
    start: at(10),
    end: at(11),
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
        start: `${DAY}T10:00:00`,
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

/** Scrolls the event to the middle of the grid and returns its centre. */
async function centre(item: ReturnType<typeof eventItem>) {
  await item.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await item.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

test("a mouse drag moves an event two hours down in the week and Annuler puts it back (1440 px)", async ({
  browser,
}) => {
  const title = unique("Revue glissée");
  const uid = await seedAppointment(title);
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  const { x, y } = await centre(eventItem(page, title));

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 96, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByText(`Événement déplacé : ${title}`)).toBeVisible();
  await expect.poll(async () => (await read(uid)).start).toBe(at(12));
  expect((await read(uid)).end).toBe(at(13));

  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect.poll(async () => (await read(uid)).start).toBe(at(10));
  expect((await read(uid)).end).toBe(at(11));
  expect(await page.locator("body").innerText()).not.toMatch(
    /\b(Undo|Event moved)\b/,
  );
  await context.close();
});

test("dragging the bottom edge resizes an event by an hour (1440 px)", async ({
  browser,
}) => {
  const title = unique("Revue étirée");
  const uid = await seedAppointment(title);
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");
  await page.getByRole("button", { name: "Semaine", exact: true }).click();
  const item = eventItem(page, title);
  await centre(item);
  const handle = (await item.locator("[data-resize-handle]").boundingBox())!;
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 48, { steps: 8 });
  await page.mouse.up();

  await expect.poll(async () => (await read(uid)).end).toBe(at(12));
  expect((await read(uid)).start).toBe(at(10));
  await context.close();
});

for (const [width, height] of [
  [360, 780],
  [390, 844],
  [430, 932],
] as const) {
  test(`at ${width} px a long press then a drag moves an event, with 44 px targets and no sideways scroll`, async ({
    browser,
  }) => {
    const title = unique("Revue tactile");
    const uid = await seedAppointment(title);
    const { context, page } = await open(browser, width, height);
    await page.goto("/#/calendar");
    await page.getByRole("button", { name: "Jour", exact: true }).click();
    const item = eventItem(page, title);
    const { x, y, box } = await centre(item);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const handle = (await item.locator("[data-resize-handle]").boundingBox())!;
    expect(handle.width).toBeGreaterThanOrEqual(44);
    expect(handle.height).toBeGreaterThanOrEqual(44);
    const cdp = await context.newCDPSession(page);
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      at_y: number,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: at_y }],
      });

    await touch("touchStart", y);
    await expect(page.locator("[data-drag-ghost]")).toBeVisible();
    for (const step of [24, 48, 72, 96]) await touch("touchMove", y + step);
    await touch("touchEnd", y + 96);

    await expect(page.getByText(`Événement déplacé : ${title}`)).toBeVisible();
    await expect.poll(async () => (await read(uid)).start).toBe(at(12));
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
