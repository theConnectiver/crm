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

// The pending invitations panel (UI-53): the count, the title that opens the
// detail sheet, a one-tap answer, and 44 px targets on a phone.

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

async function seedInvitation(title: string): Promise<string> {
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
  return ((await response.json()) as { id: string }).id;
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

test("the panel counts the invitations and its title opens the detail where the answer is stored", async ({
  browser,
}) => {
  const title = unique("Revue invitation");
  const eventId = await seedInvitation(title);
  const { context, page } = await open(browser, 1440, 900);
  await page.goto("/#/calendar");

  const pending = page.getByRole("region", { name: "Invitations en attente" });
  await expect(pending.getByText(/\d+ invitations? en attente/)).toBeAttached();
  await pending
    .getByRole("button", { name: `Voir l'invitation : ${title}` })
    .click();
  const sheet = sheetOf(page);
  await expect(sheet.getByText(title)).toBeVisible();
  await sheet.getByRole("button", { name: "Accepter" }).click();
  await expect(sheet.getByRole("button", { name: "Accepter" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const stored = await page.request.get(
    `/api/calendar/accounts/${ROOT.id}/events/${eventId}`,
  );
  expect(stored.status()).toBe(200);
  const event = (await stored.json()) as {
    participants: Record<string, { participationStatus: string }>;
  };
  expect(event.participants.p1!.participationStatus).toBe("accepted");
  await context.close();
});

for (const width of [360, 390, 430]) {
  test(`at ${width} px the invitation icons are 44 px targets and nothing scrolls sideways`, async ({
    browser,
  }) => {
    const title = unique("Cible");
    await seedInvitation(title);
    const { context, page } = await open(browser, width, 800);
    await page.goto("/#/calendar");

    const card = page
      .getByRole("region", { name: "Invitations en attente" })
      .getByRole("listitem")
      .filter({ hasText: title });
    await expect(card).toBeVisible();
    for (const name of [
      "Accepter",
      "Peut-être",
      "Refuser",
      `Voir l'invitation : ${title}`,
    ]) {
      const box = (await card.getByRole("button", { name }).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
}
