import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { mkdirSync } from "node:fs";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-P1: the start page widgets flow in a masonry that fills the content
// width, each widget has a size that survives a reload, and a phone gets one
// column. Signed in as root through the session the global setup stored.

const SHOTS = "docs/design/ui-p1";
const WIDGETS = ["tasks", "agenda", "mail", "pipeline", "activity"];

const open = async (
  browser: Browser,
  width: number,
  scheme: "light" | "dark" = "light",
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: { width, height: 1000 },
    colorScheme: scheme,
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
  const page = await context.newPage();
  await page.goto("/#/");
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("cosmo:home-layout")) localStorage.removeItem(key);
  });
  await page.goto("/#/");
  await page.reload();
  await expect(page.getByTestId("home-widgets")).toBeVisible();
  await expect(page.locator("[data-widget]")).toHaveCount(WIDGETS.length);
  // Loading skeletons gone: the heights are final.
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  return { context, page };
};

type Box = { id: string; x: number; y: number; w: number; h: number };
const boxes = async (page: Page): Promise<Box[]> =>
  page.locator("[data-widget]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = (node.firstElementChild as HTMLElement).getBoundingClientRect();
      return {
        id: (node as HTMLElement).dataset.widget!,
        x: Math.round(r.x),
        y: Math.round(r.y + window.scrollY),
        w: Math.round(r.width),
        h: Math.round(r.height),
      };
    }),
  );

for (const [width, columns] of [
  [1440, 3],
  [1920, 4],
] as const) {
  test(`at ${width} px the widgets fill ${columns} columns with no dead column`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width);
    const grid = await page.getByTestId("home-widgets").boundingBox();
    const all = await boxes(page);
    // The grid uses the whole content width: the right edge of the widgets
    // reaches the grid's right edge.
    const right = Math.max(...all.map((b) => b.x + b.w));
    expect(Math.abs(right - (grid!.x + grid!.width))).toBeLessThanOrEqual(2);
    // Every column holds a widget, and no column ends more than one widget
    // (plus the gaps) above the others.
    const template = await page
      .getByTestId("home-widgets")
      .evaluate((node) =>
        getComputedStyle(node).gridTemplateColumns.split(" "),
      );
    expect(template).toHaveLength(columns);
    const columnWidth = parseFloat(template[0]);
    const bottoms = template.map((_, index) => {
      const left = grid!.x + index * (columnWidth + 24);
      const mid = left + columnWidth / 2;
      const inColumn = all.filter((b) => b.x < mid && b.x + b.w > mid);
      expect(inColumn.length).toBeGreaterThan(0);
      return Math.max(...inColumn.map((b) => b.y + b.h));
    });
    const tallest = Math.max(...all.map((b) => b.h));
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(
      tallest + 48,
    );
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({
      path: `${SHOTS}/home-${width}-light.png`,
      fullPage: true,
    });
    await context.close();
    const dark = await open(browser, width, "dark");
    await dark.page.screenshot({
      path: `${SHOTS}/home-${width}-dark.png`,
      fullPage: true,
    });
    await dark.context.close();
  });
}

test("a size change and a reorder persist after a reload, and reset restores them", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 1440);
  const agenda = page.locator('[data-widget="agenda"]');
  await expect(agenda).toHaveAttribute("data-size", "S");
  const before = (await boxes(page)).find((b) => b.id === "agenda")!;

  await page
    .getByRole("button", { name: /Changer la taille de « Agenda du jour »/ })
    .click();
  await expect(agenda).toHaveAttribute("data-size", "M");
  await expect
    .poll(async () => (await boxes(page)).find((b) => b.id === "agenda")!.w)
    .toBeGreaterThan(before.w * 1.5);

  // Drag the activity widget onto the first one: it takes its place.
  await page
    .locator('[data-widget="activity"]')
    .getByRole("button", { name: /Déplacer « Dernière activité »/ })
    .dragTo(page.locator('[data-widget="tasks"]'));
  await expect
    .poll(
      async () =>
        await page.locator("[data-widget]").first().getAttribute("data-widget"),
    )
    .toBe("activity");

  await page.reload();
  await expect(page.locator('[data-widget="agenda"]')).toHaveAttribute(
    "data-size",
    "M",
  );
  await expect(page.locator("[data-widget]").first()).toHaveAttribute(
    "data-widget",
    "activity",
  );

  await page
    .getByRole("button", { name: "Réinitialiser la disposition" })
    .click();
  await expect(page.locator('[data-widget="agenda"]')).toHaveAttribute(
    "data-size",
    "S",
  );
  await expect(page.locator("[data-widget]").first()).toHaveAttribute(
    "data-widget",
    "tasks",
  );
  await context.close();
});

test("the corner handle snaps the widget to a size", async ({ browser }) => {
  const { context, page } = await open(browser, 1440);
  const agenda = page.locator('[data-widget="agenda"]');
  await agenda.hover();
  const corner = page.getByTestId("home-corner-agenda");
  const at = (await corner.boundingBox())!;
  await page.mouse.move(at.x + 8, at.y + 8);
  await page.mouse.down();
  await page.mouse.move(at.x + 8 + 420, at.y + 8, { steps: 8 });
  await page.mouse.up();
  await expect(agenda).toHaveAttribute("data-size", "M");
  await context.close();
});

test("at 390 px the widgets stack in one column, with no size or move control", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390);
  const all = await boxes(page);
  expect(new Set(all.map((b) => b.x)).size).toBe(1);
  await expect(
    page.getByRole("button", { name: /Changer la taille/ }),
  ).toHaveCount(0);
  const scroll = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(scroll).toBeLessThanOrEqual(0);
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/home-390.png`, fullPage: true });
  await context.close();
});
