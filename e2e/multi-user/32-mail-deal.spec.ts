import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// INT-11 (I5): one icon in the mail reader creates a deal from the mail; on the
// deals board a dropped mail is linked to a card (link + note) or creates a deal
// at the column's stage. « Annuler » removes what was made. At 360, 390, 430
// and 1440 px the icon is 44 px on a phone and the screens speak French only.

const root = actors().root;
const ACCOUNT = "acc-root";
const ICON = "Créer une affaire à partir du courrier";
const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
];

type Deal = {
  id: number;
  name: string;
  stage: string;
  company_id: number | null;
};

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

/** The fixture message has no sender: give it one, keep everything else real. */
async function withSender(page: Page, subject: string, email: string) {
  await page.route("**/messages/*/render*", (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": "default-src 'none'" },
      body: "<!doctype html><body><p>Bonjour</p></body>",
    }),
  );
  await page.route(/\/messages\/[^/]+\/content/, async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as Record<string, unknown>;
    await route.fulfill({
      response: real,
      json: { ...body, subject, from: [{ name: "Zoé Martin", email }] },
    });
  });
}

const dealsNamed = async (name: string) =>
  (
    await root.get("/api/deals?limit=1000").then((a) => a.json<Deal[]>())
  ).filter((d) => d.name === name);

const dealLinks = async (dealId: number) =>
  root
    .get(
      `/api/mail/accounts/${ACCOUNT}/links?entityType=deal&entityId=${dealId}`,
    )
    .then((a) => a.json<{ links: { id: number }[] }>().links);

const noteCount = async (dealId: number) =>
  (
    await root
      .get("/api/deal_notes?limit=1000")
      .then((a) => a.json<{ id: number; deal_id: number }[]>())
  ).filter((n) => n.deal_id === dealId).length;

/** Fires the drag events a browser fires when a mail row is dropped on the target. */
const dropMail = (target: Locator, subject: string) =>
  target.evaluate((el, s) => {
    const transfer = new DataTransfer();
    transfer.setData(
      "application/x-cosmo-mail",
      JSON.stringify({
        v: 1,
        accountId: "acc-root",
        messages: [{ id: "root-m1", threadId: null, subject: s }],
      }),
    );
    for (const type of ["dragenter", "dragover", "drop"])
      el.dispatchEvent(
        new DragEvent(type, {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
  }, subject);

// Each test leaves nothing behind, even when it fails halfway.
const madeDeals: string[] = [];
const madeCompanies: number[] = [];
test.afterEach(async () => {
  for (const name of madeDeals.splice(0)) {
    for (const deal of await dealsNamed(name)) {
      for (const link of await dealLinks(deal.id))
        await root.delete(`/api/mail/accounts/${ACCOUNT}/links/${link.id}`);
      await root.delete(`/api/deals/${deal.id}`);
    }
  }
  for (const id of madeCompanies.splice(0))
    await root.delete(`/api/companies/${id}`);
});

for (const viewport of viewports) {
  test(`creates a deal from a mail with one icon, then undoes it, at ${viewport.width} px`, async ({
    browser,
  }) => {
    const subject = unique("Devis affaire");
    madeDeals.push(subject);
    const host =
      `${unique("acme").replace(/\s+/g, "-")}.example.test`.toLowerCase();
    const company = await root.post("/api/companies", {
      name: unique("Société mail-deal"),
      website: `https://www.${host}`,
    });
    expect(company.status).toBe(201);
    const companyId = company.json<{ id: number }>().id;
    madeCompanies.push(companyId);
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await withSender(page, subject, `zoe@${host}`);
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();
    const icon = page.getByRole("button", { name: ICON });
    await expect(icon).toBeVisible();
    if (viewport.width < 760) {
      const box = (await icon.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }

    await icon.click();
    // The icon opens the one-field dialog (05b5310): confirm it.
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Créer une affaire", exact: true })
      .click();
    await expect(
      page.getByText("Affaire créée à partir du courrier"),
    ).toBeVisible();

    await expect.poll(async () => (await dealsNamed(subject)).length).toBe(1);
    const [deal] = await dealsNamed(subject);
    expect(deal!.company_id).toBe(companyId);
    expect(await dealLinks(deal!.id)).toHaveLength(1);

    // The dialog's own Annuler lingers during its close animation: wait it out.
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect.poll(async () => (await dealsNamed(subject)).length).toBe(0);
    expect(await page.locator("body").innerText()).not.toMatch(
      /Create a deal|Undo/,
    );
    await ctx.close();
  });
}

test("a mail dropped on a deal card is linked with a note, and Annuler removes both", async ({
  browser,
}) => {
  const name = unique("Affaire existante");
  madeDeals.push(name);
  const made = await root.post("/api/deals", {
    name,
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(made.status).toBe(201);
  const deal = made.json<Deal>();
  const subject = unique("Courrier lié");
  const ctx = await sessionContext(browser, viewports[3]!);
  const page = await ctx.newPage();
  await withSender(page, subject, "zoe@example.test");
  await page.goto("/#/deals");
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();

  await dropMail(page.locator(`[data-rfd-draggable-id="${deal.id}"]`), subject);
  await expect(
    page.getByText("Courrier lié à l’affaire, note ajoutée"),
  ).toBeVisible();

  await expect.poll(async () => (await dealLinks(deal.id)).length).toBe(1);
  expect(await noteCount(deal.id)).toBe(1);

  await dropMail(page.locator(`[data-rfd-draggable-id="${deal.id}"]`), subject);
  await expect(
    page.getByText("Ce courrier est déjà lié à cette affaire"),
  ).toBeVisible();
  expect(await dealLinks(deal.id)).toHaveLength(1);
  expect(await noteCount(deal.id)).toBe(1);

  await page
    .getByRole("button", { name: "Annuler", exact: true })
    .first()
    .click();
  await expect.poll(async () => (await dealLinks(deal.id)).length).toBe(0);
  // The undo removes the link first, then the note: wait for the note too.
  await expect.poll(() => noteCount(deal.id)).toBe(0);
  expect(await dealsNamed(name)).toHaveLength(1);
  await ctx.close();
});

test("a mail dropped on a column creates a deal at that stage, and Annuler removes it", async ({
  browser,
}) => {
  const subject = unique("Courrier colonne");
  madeDeals.push(subject);
  // The board only renders its stage columns when at least one deal exists:
  // seed one so this test owns its precondition.
  const anchorName = unique("Affaire ancre");
  madeDeals.push(anchorName);
  const anchor = await root.post("/api/deals", {
    name: anchorName,
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(anchor.status).toBe(201);
  const ctx = await sessionContext(browser, viewports[3]!);
  const page = await ctx.newPage();
  await withSender(
    page,
    subject,
    `zoe@${unique("libre").replace(/\s+/g, "-").toLowerCase()}.example.test`,
  );
  await page.goto("/#/deals");
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();

  await dropMail(
    page.locator('[data-rfd-droppable-id="opportunity"]'),
    subject,
  );
  await expect(
    page.getByText("Affaire créée à partir du courrier"),
  ).toBeVisible();

  await expect.poll(async () => (await dealsNamed(subject)).length).toBe(1);
  expect((await dealsNamed(subject))[0]!.stage).toBe("opportunity");
  await expect(
    page.getByRole("region", { name: "Opportunité" }).getByText(subject),
  ).toBeVisible();

  await page
    .getByRole("button", { name: "Annuler", exact: true })
    .first()
    .click();
  await expect.poll(async () => (await dealsNamed(subject)).length).toBe(0);
  await ctx.close();
});
