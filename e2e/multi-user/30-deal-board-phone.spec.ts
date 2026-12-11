import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The deal board on a phone (UI-35), through the page signed in as the
// super-admin: sticky stage tabs with counters, one stage at a time, and the
// stage menu icon that moves a card with an "Annuler" toast. Desktop drag and
// drop is asserted by 11-deals-screen.spec.ts.

test.describe.configure({ mode: "serial" });

type Deal = { id: number; name: string; stage: string };

const people = actors();
let context: BrowserContext;
let page: Page;
let companyId: number;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 390, height: 780 },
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
  const company = await people.root.post("/api/companies", {
    name: unique("Société deal-board-phone"),
  });
  expect(company.status).toBe(201);
  companyId = company.json<{ id: number }>().id;
});

test.afterAll(async () => {
  await context.close();
});

const makeDeal = async (name: string, stage: string): Promise<Deal> => {
  const made = await people.root.post("/api/deals", {
    name,
    company_id: companyId,
    stage,
    amount: 1000,
    index: 0,
  });
  expect(made.status).toBe(201);
  return made.json<Deal>();
};

const stageOf = async (deal: Deal) =>
  (await people.root.get(`/api/deals/${deal.id}`)).json<Deal>().stage;

const openBoard = async () => {
  await page.goto("/#/deals");
  await page.reload();
  await expect(page.getByRole("tablist")).toBeVisible();
};

for (const width of [430, 390, 360]) {
  test(`at ${width} px: tabs with counters, one stage at a time, 44 px targets, move with Annuler`, async () => {
    await page.setViewportSize({ width, height: 780 });
    const name = unique("Tactile");
    const deal = await makeDeal(name, "opportunity");
    await openBoard();

    // Tabs with a counter, the first stage open, the other stage not shown.
    const tabs = page.getByRole("tablist");
    const first = tabs.getByRole("tab", { name: /^Opportunité\W*\d+$/ });
    await expect(first).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("region", { name: "Opportunité" }).getByText(name),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Gagnée" })).toHaveCount(0);

    // 44 px targets and no sideways scroll of the page.
    for (const tab of await tabs.getByRole("tab").all()) {
      expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
    const menu = page.getByLabel(new RegExp(`Déplacer\\W+${name}\\W+vers`));
    const menuBox = (await menu.boundingBox())!;
    expect(menuBox.width).toBeGreaterThanOrEqual(43.5);
    expect(menuBox.height).toBeGreaterThanOrEqual(43.5);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);

    // Move with the stage menu: the toast says where, the API shows it.
    const moved = page.waitForResponse(
      (r) =>
        /\/api\/deals\/\d+$/.test(r.url()) &&
        r.request().method() === "PATCH" &&
        r.status() === 200,
    );
    await menu.selectOption("won");
    await moved;
    await expect(page.getByText(/déplacée vers l'étape Gagnée/)).toBeVisible();
    await expect.poll(() => stageOf(deal)).toBe("won");
    await expect(
      page.getByRole("region", { name: "Opportunité" }).getByText(name),
    ).toHaveCount(0);

    // Annuler puts it back.
    await page.getByRole("button", { name: "Annuler", exact: true }).click();
    await expect.poll(() => stageOf(deal)).toBe("opportunity");
    await expect(
      page.getByRole("region", { name: "Opportunité" }).getByText(name),
    ).toBeVisible();

    // The text of the board is French.
    expect(await page.locator("main").innerText()).not.toMatch(
      /Owner|Company|Add a deal|Move /,
    );
  });
}

test("the stage tabs stay under the top bar while the page scrolls", async () => {
  await page.setViewportSize({ width: 390, height: 780 });
  const stamp = unique("Long");
  for (let i = 0; i < 12; i += 1) {
    await makeDeal(`${stamp} ${i}`, "opportunity");
  }
  await openBoard();

  await page.evaluate(() => window.scrollTo(0, 600));

  const tabs = page.getByRole("tablist");
  await expect(tabs).toBeInViewport();
  await expect
    .poll(async () => (await tabs.boundingBox())!.y)
    .toBeGreaterThanOrEqual(40);
  await expect
    .poll(async () => (await tabs.boundingBox())!.y)
    .toBeLessThanOrEqual(64);
});
