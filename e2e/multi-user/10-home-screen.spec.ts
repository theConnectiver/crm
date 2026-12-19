import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The start page (UX-Home, UI-20): no installation assistant, Cockpit "À faire maintenant"
// (overdue and today's tasks with their actions, deals to follow up, the
// appointments and mail links) and the latest activity. Signed in as root through the
// session the global setup stored.

const people = actors();
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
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
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test("the start page loads clean, without installation assistant", async () => {
  const problems: string[] = [];
  page.on(
    "console",
    (m) => m.type() === "error" && problems.push(`console: ${m.text()}`),
  );
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on(
    "response",
    (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`),
  );
  await page.addInitScript(() =>
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`csp: ${e.violatedDirective} ${e.blockedURI}`),
    ),
  );
  await page.goto("/#/");
  await expect(
    page.getByRole("heading", { name: "Accueil", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "À faire maintenant", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Dernière activité" }),
  ).toBeVisible();
  const text = (await page.locator("body").textContent()) ?? "";
  expect(text).not.toContain("Installer Atomic CRM");
  expect(text).not.toContain("Et ensuite ?");
  expect(text).not.toContain("undefined");
  await page.waitForLoadState("networkidle");
  expect(problems).toEqual([]);
});

test("the cockpit links open a screen that is not the not-found page", async () => {
  await page.goto("/#/");
  const cockpit = page.getByRole("region", { name: "À faire maintenant" });
  const links = [
    cockpit.getByRole("link", { name: /Rendez-vous aujourd'hui/ }),
    cockpit.getByRole("link", { name: /Mails à traiter/ }),
  ];
  for (const link of links) {
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Page introuvable");
    await page.goto("/#/");
  }
});

// The cockpit lists the oldest overdue tasks first, in a capped page, and at
// most 5 deals (1f04f95): a record that must show up is dated far enough back
// to sort first, however many records the earlier specs left behind.
const LONG_AGO = () =>
  new Date(Date.now() - 5 * 365 * 86_400_000).toISOString();

test("an overdue task and an overdue deal show up with a working open link", async () => {
  const contact = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: unique("Home"),
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  const taskText = unique("Retard home-screen");
  const task = await people.root.post("/api/tasks", {
    contact_id: contact.json<{ id: number }>().id,
    type: "none",
    text: taskText,
    due_date: LONG_AGO(),
  });
  expect(task.status).toBe(201);
  const dealName = unique("Affaire home-screen");
  const deal = await people.root.post("/api/deals", {
    name: dealName,
    stage: "opportunity",
    amount: 1000,
    index: 0,
    expected_closing_date: LONG_AGO(),
  });
  expect(deal.status).toBe(201);

  await page.goto("/#/");
  // The previous test left the page on this address: reload to read the new records.
  await page.reload();
  const overdue = page.getByRole("region", { name: /^En retard/ });
  await expect(overdue.getByText(taskText)).toBeVisible();
  await expect(
    overdue.getByRole("button", { name: `Fait : ${taskText}` }),
  ).toBeVisible();
  const deals = page.getByRole("region", { name: /^Affaires à relancer/ });
  await expect(deals.getByText(dealName)).toBeVisible();
  await deals.getByRole("link", { name: `Ouvrir : ${dealName}` }).click();
  await expect(page).toHaveURL(/#\/deals\/\d+\/show/);
  await expect(page.locator("body")).not.toContainText("Page introuvable");
});

test("marking an overdue task done removes it from the cockpit", async () => {
  const contact = await people.root.post("/api/contacts", {
    first_name: "Bob",
    last_name: unique("Done"),
    email_jsonb: [],
  });
  const taskText = unique("A terminer");
  const task = await people.root.post("/api/tasks", {
    contact_id: contact.json<{ id: number }>().id,
    type: "none",
    text: taskText,
    due_date: LONG_AGO(),
  });
  expect(task.status).toBe(201);
  await page.goto("/#/");
  await page.reload();
  await expect(page.getByText(taskText, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: `Fait : ${taskText}` }).click();
  // The row goes; the screen-reader announcement keeps the text, so match the row alone.
  await expect(page.getByText(taskText, { exact: true })).toBeHidden();
  await expect(
    page.getByRole("button", { name: `Fait : ${taskText}` }),
  ).toBeHidden();
});

// L22 shell (D36-D38): on a phone every link of the start page, the brand link
// and the palette field are at least 44 px, and the palette closes by its
// French label.
for (const [width, height] of [
  [390, 844],
  [360, 780],
] as const) {
  test(`the start page and the palette work with a thumb at ${width} px`, async ({
    browser,
  }) => {
    const phone = await browser.newContext({
      viewport: { width, height },
      extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
    });
    const [name, ...value] = sessionCookies().root.split("=");
    await phone.addCookies([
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
    const p = await phone.newPage();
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
    await p.goto("/#/");
    await expect(
      p.getByRole("heading", { name: "Accueil", level: 1 }),
    ).toBeVisible();
    await p.waitForLoadState("networkidle");

    const small = await p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a[href]")]
        .filter(
          (a) =>
            a.getClientRects().length > 0 &&
            !a.matches(".sr-only") &&
            !a.querySelector("[data-slot=avatar]"),
        )
        .map((a) => ({ a, box: a.getBoundingClientRect() }))
        .filter(({ box }) => box.height < 44 || box.width < 44)
        .map(
          ({ a, box }) => `${a.textContent?.trim()} ${box.width}x${box.height}`,
        ),
    );
    expect(small).toEqual([]);

    await p.getByRole("button", { name: "Rechercher", exact: true }).click();
    const field = p.getByPlaceholder("Rechercher dans Cosmo");
    await expect(field).toBeVisible();
    expect((await field.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await field.fill("Cont");
    await expect(
      p.getByRole("option", { name: "Contacts", exact: true }),
    ).toBeVisible();
    await p.getByRole("button", { name: "Fermer la recherche" }).click();
    await expect(field).toBeHidden();
    expect(problems).toEqual([]);
    await phone.close();
  });
}
