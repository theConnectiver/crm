import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// UI-31: the deal record and edit sheet. A closing date stored as a full ISO
// date-time reads as a date, nothing holds a focus ring and no tooltip is open
// on arrival, Delete is the last action, and the edit footer stays whole on
// screen at 360, 390, 430 and 1440 px.

const people = actors();
let context: BrowserContext;
let page: Page;
let dealId: number;
let dealName: string;

const viewports = [
  [360, 780],
  [390, 844],
  [430, 932],
  [1440, 900],
] as const;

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
  const company = await people.root.post("/api/companies", {
    name: unique("Société deal-sheet"),
  });
  expect(company.status).toBe(201);
  dealName = unique("Fiche");
  const deal = await people.root.post("/api/deals", {
    name: dealName,
    company_id: company.json<{ id: number }>().id,
    stage: "opportunity",
    amount: 1000,
    index: 0,
    expected_closing_date: "2030-03-05T00:00:00.000Z",
  });
  expect(deal.status).toBe(201);
  dealId = deal.json<{ id: number }>().id;
});

test.afterAll(async () => {
  await context.close();
});

for (const [width, height] of viewports) {
  test(`the record opens neutral and reads the date at ${width} px (E1)`, async () => {
    await page.setViewportSize({ width, height });
    await page.goto(`/#/deals/${dealId}/show`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("[data-page-header-title]")).toHaveText(
      dealName,
    );

    await expect(dialog.getByText("5 mars 2030")).toBeVisible();
    await expect(dialog.getByText("Date invalide")).toHaveCount(0);

    // Focus is on the dialog itself: no ring on any control, no tooltip.
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("data-slot")),
      )
      .toBe("dialog-content");
    expect(
      await page.evaluate(
        () => getComputedStyle(document.activeElement!).outlineStyle,
      ),
    ).toBe("none");
    await expect(page.locator("[data-slot=tooltip-content]")).toHaveCount(0);
  });

  test(`the edit sheet lists Delete last and keeps its footer whole at ${width} px (E2, E3)`, async () => {
    await page.setViewportSize({ width, height });
    await page.goto(`/#/deals/${dealId}`);
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("button", { name: "Enregistrer" }),
    ).toBeVisible();

    // E2: the back link comes before Delete in the header.
    const deleteAfterBack = await page.evaluate(() => {
      const back = document.querySelector("[data-action=backToRecord]")!;
      const trash = document.querySelector("[data-action=trash]")!;
      return Boolean(
        back.compareDocumentPosition(trash) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    expect(deleteAfterBack).toBe(true);

    // E1 on the edit sheet: neutral focus too.
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("data-slot")),
      )
      .toBe("dialog-content");
    await expect(page.locator("[data-slot=tooltip-content]")).toHaveCount(0);

    // E3: without scrolling, Cancel and Save are whole on screen and 44 px high
    // under 768 px.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    const footer = await page.evaluate(() =>
      [...document.querySelectorAll("[role=dialog] [role=toolbar] button")].map(
        (b) => {
          const box = b.getBoundingClientRect();
          return {
            left: box.left,
            right: box.right,
            bottom: box.bottom,
            height: box.height,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
          };
        },
      ),
    );
    expect(footer).toHaveLength(2);
    for (const box of footer) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(box.viewportWidth + 0.5);
      expect(box.bottom).toBeLessThanOrEqual(box.viewportHeight + 0.5);
      if (width < 768) expect(box.height).toBeGreaterThanOrEqual(43.5);
    }

    // Scrolled to the end, the footer covers no field.
    await dialog.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const overlap = await page.evaluate(() => {
      const toolbar = document.querySelector("[role=dialog] [role=toolbar]")!;
      const fields = toolbar.previousElementSibling!.getBoundingClientRect();
      return fields.bottom - toolbar.getBoundingClientRect().top;
    });
    expect(overlap).toBeLessThanOrEqual(0.5);

    // No sideways scroll.
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
  });
}

test("saving the edit sheet stores the plain day of a date-time closing date (E4)", async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/deals/${dealId}`);
  const closing = page.getByLabel("Date de clôture prévue");
  await expect(closing).toHaveValue("05/03/2030");
  await page
    .getByLabel("Nom", { exact: false })
    .first()
    .fill(dealName + " bis");
  const saved = page.waitForResponse(
    (r) =>
      /\/api\/deals\/\d+$/.test(r.url()) &&
      r.request().method() === "PATCH" &&
      r.status() === 200,
  );
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await saved;
  const after = (await people.root.get(`/api/deals/${dealId}`)).json<{
    expected_closing_date: string;
  }>();
  expect(after.expected_closing_date).toBe("2030-03-05");
});
