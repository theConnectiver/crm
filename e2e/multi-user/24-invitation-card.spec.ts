import {
  expect,
  test,
  type Browser,
  type BrowserContext,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  fixtureGet,
  freshAddress,
  sessionCookies,
  type FixtureState,
} from "./support.ts";

// INT-2 (I1, D-I5): the mail view shows the invitation card with Accepter,
// Peut-être and Refuser. A tap adds the event to the Agenda and the REPLY
// reaches the organizer (recorded by the calendar fixture); a second tap
// changes the answer; "Annuler" removes the event; an unverified sender gets a
// warning. At 360, 390, 430 and 1440 px the icons are 44 px on a phone and the
// screens speak French only.

const root = actors().root;
const UID = "e2e-invitation-1@example.com";
const TITLE = "Revue trimestrielle e2e";
const SUBJECT = "Invitation : Revue trimestrielle e2e";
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

const replies = async () =>
  (await fixtureGet<FixtureState>("/__fixture/state")).sentReplies.filter(
    (r) => r.uid === UID,
  );

const eventsNamed = async () => {
  const answer = await root
    .get("/api/calendar/accounts/acc-root/events?limit=200")
    .then((a) => a.json<unknown>());
  const list = (
    Array.isArray(answer) ? answer : (answer as { events: unknown[] }).events
  ) as { id: string; title: string }[];
  return list.filter((e) => e.title === TITLE);
};

// Each test leaves nothing behind, even when it fails halfway.
test.afterEach(async () => {
  for (const event of await eventsNamed()) {
    await root.delete(`/api/calendar/accounts/acc-root/events/${event.id}`);
  }
});

async function openInvitation(
  ctx: BrowserContext,
  mobile: boolean,
  unverified = false,
) {
  const page = await ctx.newPage();
  if (unverified) {
    await page.route(/\/messages\/[^/]+\/invitation$/, async (route) => {
      const real = await route.fetch();
      const body = (await real.json()) as {
        invitation: Record<string, unknown>;
      };
      await route.fulfill({
        response: real,
        json: { ...body, invitation: { ...body.invitation, verified: false } },
      });
    });
  }
  await page.goto("/#/mail");
  if (mobile) {
    await page.getByRole("button", { name: /Boîtes et dossiers/ }).click();
  }
  await page
    .getByRole("button", { name: /Invitations/ })
    .first()
    .click();
  await page.getByRole("button", { name: SUBJECT }).click();
  const card = page.getByRole("region", { name: "Invitation" });
  await expect(card).toBeVisible();
  return { page, card };
}

for (const viewport of viewports) {
  test(`answers an invitation and changes the answer, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const mobile = viewport.width < 760;
    const ctx = await sessionContext(browser, viewport);
    const { page, card } = await openInvitation(ctx, mobile);
    await expect(card.getByText(TITLE)).toBeVisible();
    await expect(
      card.getByText("Expéditeur non vérifié", { exact: false }),
    ).toHaveCount(0);
    for (const name of ["Accepter", "Peut-être", "Refuser"]) {
      const box = (await card.getByRole("button", { name }).boundingBox())!;
      if (mobile) {
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
    const before = (await replies()).length;

    await card.getByRole("button", { name: "Accepter" }).click();
    await expect(
      page.getByText("Réponse envoyée à l’organisateur"),
    ).toBeVisible();
    await expect.poll(async () => (await eventsNamed()).length).toBe(1);
    await expect.poll(async () => (await replies()).length).toBe(before + 1);
    expect((await replies()).at(-1)).toMatchObject({
      from: "root@example.test",
      to: "alice@example.com",
      status: "accepted",
    });

    await card.getByRole("button", { name: "Peut-être" }).click();
    await expect.poll(async () => (await replies()).length).toBe(before + 2);
    expect((await replies()).at(-1)?.status).toBe("tentative");
    expect(await eventsNamed()).toHaveLength(1);

    expect(await page.locator("body").innerText()).not.toMatch(
      /\b(Accept|Decline|Undo|Unverified)\b/,
    );
    await ctx.close();
  });
}

for (const viewport of viewports) {
  test(`removes the added event when the user taps Annuler, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const { page, card } = await openInvitation(ctx, viewport.width < 760);

    await card.getByRole("button", { name: "Accepter" }).click();
    await expect.poll(async () => (await eventsNamed()).length).toBe(1);
    await page.getByRole("button", { name: "Annuler", exact: true }).click();

    await expect.poll(async () => (await eventsNamed()).length).toBe(0);
    // The organizer is not left with "accepted".
    expect((await replies()).at(-1)?.status).toBe("declined");
    await ctx.close();
  });
}

test("warns about an unverified sender and still answers only on a tap", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, viewports[1]!);
  const before = (await replies()).length;
  const { card } = await openInvitation(ctx, true, true);

  await expect(
    card.getByText("Expéditeur non vérifié", { exact: false }),
  ).toBeVisible();
  expect(await replies()).toHaveLength(before);
  expect(await eventsNamed()).toHaveLength(0);
  await ctx.close();
});
