import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// INT-7 (I4): the mail reader shows a "Rendez-vous détecté" card for a mail whose
// text proposes an appointment. One tap adds the event (notification with
// "Annuler", which cancels it again); the dismiss icon hides the card for that
// message, also after a reload. At 360, 390, 430 and 1440 px the icons are 44 px
// on a phone and the screens speak French only.

const root = actors().root;
const ACCOUNT = "acc-root";
const MESSAGE = "root-m1";
const OUTCOME = `/api/mail/accounts/${ACCOUNT}/messages/${MESSAGE}/appointments/outcome`;
const ADD = "Ajouter à l’agenda";
const DISMISS = "Ignorer cette suggestion";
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

/** The fixture mail has no appointment text: propose one, keep the real outcome. */
async function proposeAppointment(page: Page, title: string) {
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Bonjour</p></body>",
    }),
  );
  await page.route(/\/messages\/[^/]+\/appointments$/, async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as { outcome: string | null };
    await route.fulfill({
      response: real,
      json: {
        ...body,
        candidates: body.outcome
          ? []
          : [
              {
                start: "2099-01-12T14:00:00+01:00",
                allDay: false,
                title,
                place: "bureau",
                sourceSpan: { start: 0, end: 10, text: "rdv mardi" },
              },
            ],
      },
    });
  });
}

const appointmentsNamed = async (title: string) =>
  (
    await root
      .get(`/api/calendar/accounts/${ACCOUNT}/appointments`)
      .then((a) => a.json<{ uid: string; title: string; status: string }[]>())
  ).filter((e) => e.title === title);

// Each test leaves nothing behind, even when it fails halfway.
const made: string[] = [];
test.afterEach(async () => {
  for (const title of made.splice(0)) {
    for (const e of await appointmentsNamed(title)) {
      await root.post(
        `/api/calendar/accounts/${ACCOUNT}/appointments/${encodeURIComponent(e.uid)}/cancel`,
        {},
      );
    }
  }
  await root.delete(OUTCOME);
});

async function openMail(page: Page) {
  await page.goto("/#/mail");
  await page.getByRole("button", { name: "Private to root" }).click();
  const card = page.getByRole("region", { name: "Rendez-vous détecté" });
  await expect(card).toBeVisible();
  return card;
}

for (const viewport of viewports) {
  test(`adds the detected appointment with one tap and cancels it with Annuler, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const title = unique("Réunion e2e");
    made.push(title);
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await proposeAppointment(page, title);
    const card = await openMail(page);

    await expect(card.getByText(title)).toBeVisible();
    await expect(card.getByText("Lieu : bureau")).toBeVisible();
    await expect(card.getByText("Avec :", { exact: false })).toBeVisible();
    if (viewport.width < 760) {
      for (const name of [ADD, DISMISS]) {
        const box = (await card.getByRole("button", { name }).boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }

    await card.getByRole("button", { name: ADD }).click();
    await expect(
      page.getByText("Rendez-vous ajouté à l’agenda", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () => (await appointmentsNamed(title)).length)
      .toBe(1);
    expect((await appointmentsNamed(title))[0]).toMatchObject({
      status: "confirmed",
    });

    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect
      .poll(async () => (await appointmentsNamed(title))[0]?.status)
      .toBe("cancelled");
    await expect(card.getByRole("button", { name: ADD })).toBeVisible();

    expect(await page.locator("body").innerText()).not.toMatch(
      /\b(Add to the calendar|Dismiss|Undo|Detected appointment)\b/,
    );
    await ctx.close();
  });
}

test("dismissing the suggestion hides it for that message, also after a reload", async ({
  browser,
}) => {
  const title = unique("Réunion ignorée");
  made.push(title);
  const ctx = await sessionContext(browser, viewports[1]!);
  const page = await ctx.newPage();
  await proposeAppointment(page, title);
  const card = await openMail(page);

  await card.getByRole("button", { name: DISMISS }).click();
  await expect(card).toHaveCount(0);
  expect(await appointmentsNamed(title)).toHaveLength(0);

  // The reload keeps the open message (the URL names it), so the reader comes
  // back by itself and its suggestion card fetches the suggestions again, then
  // renders nothing until that response lands. Register the waiter BEFORE the
  // reload so the response cannot be missed, and assert absence only after it.
  const suggestionsReloaded = page.waitForResponse(
    (r) =>
      r.request().method() === "GET" &&
      r.url().includes(`/messages/${MESSAGE}/appointments`),
  );
  await page.reload();
  const response = await suggestionsReloaded;
  expect(response.status()).toBe(200);
  expect(((await response.json()) as { outcome: string | null }).outcome).toBe(
    "dismissed",
  );
  await expect(page.getByRole("article")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Rendez-vous détecté" }),
  ).toHaveCount(0);
  await ctx.close();
});
