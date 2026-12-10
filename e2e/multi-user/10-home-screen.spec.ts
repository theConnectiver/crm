import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The start page (UX-Home, UI-20): no installation assistant, four summary
// cards whose counts are the API answers and that all reach a working route,
// the user's tasks and the latest activity. Signed in as root through the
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
    page.getByRole("heading", { name: "Mes prochaines tâches" }),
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

test("every summary card opens a screen that is not the not-found page", async () => {
  await page.goto("/#/");
  const cards = page.getByTestId("home-summary").getByRole("link");
  await expect(cards).toHaveCount(4);
  const hrefs = await cards.evaluateAll((links) =>
    links.map((link) => link.getAttribute("href")),
  );
  expect(hrefs).toHaveLength(4);
  for (const href of hrefs) {
    await page.goto(`/${href}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Page introuvable");
  }
});

test("the task and deal cards show the numbers the API answers", async () => {
  const contact = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: unique("Home"),
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  const task = await people.root.post("/api/tasks", {
    contact_id: contact.json<{ id: number }>().id,
    type: "none",
    text: unique("Retard home-screen"),
    due_date: new Date(Date.now() - 3 * 86_400_000).toISOString(),
  });
  expect(task.status).toBe(201);
  const deal = await people.root.post("/api/deals", {
    name: unique("Affaire home-screen"),
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(deal.status).toBe(201);

  const users = (await people.root.get("/api/users")).json<
    { id: number; email: string }[]
  >();
  const myId = users.find(
    (user) => user.email.toLowerCase() === account("root").email.toLowerCase(),
  )!.id;
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const tasks = (
    await people.root.get(`/api/tasks?owner_id=${myId}&limit=1000`)
  ).json<{ due_date: string | null; done_date: string | null }[]>();
  const overdue = tasks.filter(
    (row) =>
      !row.done_date && row.due_date && new Date(row.due_date) < midnight,
  ).length;
  const deals = (
    await people.root.get("/api/deals?archived_at@is=null&limit=1000")
  ).json<{ stage: string }[]>();
  const open = deals.filter(
    (row) => !["won", "lost"].includes(row.stage),
  ).length;

  await page.goto("/#/");
  await expect(page.getByTestId("home-card-tasks")).toHaveText(
    `Tâches en retard${overdue}`,
  );
  await expect(page.getByTestId("home-card-deals")).toContainText(
    `Affaires ouvertes${open}`,
  );
  // the mail and event cards are settled (a number or an empty state), never stuck loading
  await expect(page.getByTestId("home-card-mail")).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.getByTestId("home-card-events")).not.toHaveAttribute(
    "aria-busy",
    "true",
  );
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
