import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import { actors, baseUrl, freshAddress, sessionCookies } from "./support.ts";

// INT-8 (I5): a mail becomes an agenda event with one icon in the reader (the
// touch path) or by dragging its row onto a day of the tray (a wide screen).
// Each creation shows a notification with "Annuler", which cancels the event.

const root = actors().root;
const ACCOUNT = "acc-root";
const SUBJECT = "Private to root";
const ICON = "Créer un événement à partir du courrier";
const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
];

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

const events = async () =>
  (
    await root
      .get(`/api/calendar/accounts/${ACCOUNT}/appointments`)
      .then((a) => a.json<{ uid: string; title: string; status: string }[]>())
  ).filter((e) => e.title === SUBJECT && e.status !== "cancelled");

// Each test leaves nothing behind, even when it fails halfway.
test.afterEach(async () => {
  for (const e of await events()) {
    await root.post(
      `/api/calendar/accounts/${ACCOUNT}/appointments/${encodeURIComponent(e.uid)}/cancel`,
      {},
    );
  }
});

for (const viewport of viewports) {
  test(`creates an event from the open mail with one icon and cancels it with Annuler, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.goto("/#/mail");
    await page.getByRole("button", { name: SUBJECT }).click();
    const icon = page.getByRole("button", { name: ICON });
    await expect(icon).toBeVisible();
    if (viewport.width < 760) {
      const box = (await icon.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await icon.click();

    await expect(page.getByText(`Événement créé : ${SUBJECT}`)).toBeVisible();
    await expect.poll(async () => (await events()).length).toBe(1);

    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect.poll(async () => (await events()).length).toBe(0);
    expect(await page.locator("body").innerText()).not.toMatch(
      /\b(Create an event|Undo|Event created)\b/,
    );
    await ctx.close();
  });
}

test("dragging a mail row onto a day of the tray creates an event (1440 px)", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, viewports[3]!);
  const page = await ctx.newPage();
  await page.goto("/#/mail");
  const row = page.getByRole("listitem").filter({ hasText: SUBJECT });
  await expect(row).toBeVisible();
  const from = (await row.boundingBox())!;

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 40, from.y + 40, {
    steps: 5,
  });
  const tray = page.getByRole("region", { name: "Déposer sur l’agenda" });
  await expect(tray).toBeVisible();
  const target = (await tray.getByRole("listitem").nth(1).boundingBox())!;
  await page.mouse.move(
    target.x + target.width / 2,
    target.y + target.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();

  await expect(page.getByText(`Événement créé : ${SUBJECT}`)).toBeVisible();
  await expect.poll(async () => (await events()).length).toBe(1);
  await expect(tray).toHaveCount(0);
  await ctx.close();
});
