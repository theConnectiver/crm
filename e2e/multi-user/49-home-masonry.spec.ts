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
const GAP = 24;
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

/** Bottom of the lowest card in each of the grid's columns. */
const columnBottoms = (
  all: Box[],
  gridLeft: number,
  columnWidth: number,
  count: number,
) =>
  Array.from({ length: count }, (_, index) => {
    const mid = gridLeft + index * (columnWidth + GAP) + columnWidth / 2;
    const inColumn = all.filter((b) => b.x < mid && b.x + b.w > mid);
    expect(inColumn.length).toBeGreaterThan(0);
    return Math.max(...inColumn.map((b) => b.y + b.h));
  });

for (const [width, expected] of [
  [1440, 3],
  [2000, 4],
] as const) {
  test(`at ${width} px the widgets fill ${expected} columns and pack with no hole`, async ({
    browser,
  }) => {
    const { context, page } = await open(browser, width);
    const grid = await page.getByTestId("home-widgets").boundingBox();
    const all = await boxes(page);
    // The grid uses the whole content width.
    const right = Math.max(...all.map((b) => b.x + b.w));
    expect(Math.abs(right - (grid!.x + grid!.width))).toBeLessThanOrEqual(2);
    const count = Number(
      await page.getByTestId("home-widgets").getAttribute("data-columns"),
    );
    expect(count).toBe(expected);
    const columnWidth = (grid!.width - GAP * (count - 1)) / count;
    // Every column holds a widget and all columns end on the same line: no
    // large empty area under the shortest one.
    const bottoms = columnBottoms(all, grid!.x, columnWidth, count);
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThanOrEqual(
      GAP,
    );
    // Inside a column the cards follow each other with the normal gap only.
    for (let index = 0; index < count; index++) {
      const mid = grid!.x + index * (columnWidth + GAP) + columnWidth / 2;
      const stack = all
        .filter((b) => b.x < mid && b.x + b.w > mid)
        .sort((a, b) => a.y - b.y);
      stack.slice(1).forEach((card, at) => {
        const between = card.y - (stack[at].y + stack[at].h);
        expect(between).toBeGreaterThanOrEqual(GAP - 2);
        expect(between).toBeLessThanOrEqual(GAP + 2);
      });
    }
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

test("at 390 px the widgets stack in one column and can be moved and resized with buttons", async ({
  browser,
}) => {
  const { context, page } = await open(browser, 390);
  const all = await boxes(page);
  expect(new Set(all.map((b) => b.x)).size).toBe(1);
  const scroll = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(scroll).toBeLessThanOrEqual(0);

  // Reorder and resize are plain buttons of at least 44 px, no drag needed.
  const down = page.getByRole("button", {
    name: /Descendre « Mes prochaines tâches »/,
  });
  const resize = page.getByRole("button", {
    name: /Changer la taille de « Mes prochaines tâches »/,
  });
  const reset = page.getByRole("button", {
    name: "Réinitialiser la disposition",
  });
  for (const control of [down, resize, reset]) {
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole("button", { name: /Déplacer « / })).toHaveCount(
    0,
  );
  await down.click();
  await expect
    .poll(async () =>
      page.locator("[data-widget]").nth(1).getAttribute("data-widget"),
    )
    .toBe("tasks");
  await resize.click();
  await expect(page.locator('[data-widget="tasks"]')).toHaveAttribute(
    "data-size",
    "L",
  );
  await reset.click();
  await expect(page.locator("[data-widget]").first()).toHaveAttribute(
    "data-widget",
    "tasks",
  );
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({
    path: `${SHOTS}/home-390-light.png`,
    fullPage: true,
  });
  await context.close();
  const dark = await open(browser, 390, "dark");
  await dark.page.screenshot({
    path: `${SHOTS}/home-390-dark.png`,
    fullPage: true,
  });
  await dark.context.close();
});
