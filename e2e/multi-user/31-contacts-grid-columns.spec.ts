import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// UI-28: the contacts table header is dragged (mouse and finger), clicked to
// sort and resized; the order and the widths survive a reload. On a phone the
// chooser moves a column by a finger drag. The contact rows come from an
// in-memory stand-in for /api/contacts_summary (as in 10-contacts-grid.spec.ts),
// the order and the widths are kept by the browser store of the context.

const rows = [
  {
    id: 9101,
    first_name: "Ada",
    last_name: "Lovelace",
    title: "CTO",
    last_seen: "2026-11-01T10:00:00.000Z",
    status: "warm",
    tags: [],
    nb_tasks: 0,
  },
  {
    id: 9102,
    first_name: "Grace",
    last_name: "Hopper",
    title: "Amirale",
    last_seen: "2026-11-02T10:00:00.000Z",
    status: "hot",
    tags: [],
    nb_tasks: 0,
  },
];

async function openContext(
  browser: Browser,
  width: number,
  height: number,
  touch = false,
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
    hasTouch: touch,
    isMobile: touch && width < 768,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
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
  return context;
}

/** Answers the list from `rows` and records the `order` parameter of every request. */
async function standInContacts(page: Page): Promise<string[]> {
  const orders: string[] = [];
  await page.route("**/api/contacts_summary*", (route) => {
    orders.push(new URL(route.request().url()).searchParams.get("order") ?? "");
    return route.fulfill({
      json: rows,
      headers: { "content-range": `items 0-1/${rows.length}` },
    });
  });
  return orders;
}

const table = (page: Page) =>
  page.getByRole("table", { name: "Liste des contacts" });
const labels = (page: Page) =>
  page.locator("thead th[aria-sort]").allTextContents();
const header = (page: Page, column: string) =>
  page.getByRole("button", { name: `Trier par ${column}` });

async function center(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("element has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The box of an element once it stops moving: the chooser sheet slides in, and a finger aims at the settled place. */
async function settledBox(locator: Locator) {
  let previous = "";
  await expect
    .poll(async () => {
      const box = JSON.stringify(await locator.boundingBox());
      const stable = box === previous;
      previous = box;
      return stable;
    })
    .toBe(true);
  return JSON.parse(previous) as {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/** A finger drag: a press that lifts the item, then a move, then a release (Chromium touch events). */
async function touchDrag(
  page: Page,
  from: { x: number; y: number },
  to: { x: number; y: number },
  lifted: Locator,
) {
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [from],
  });
  await expect(lifted).toHaveCSS("position", "fixed");
  const steps = 12;
  for (let step = 1; step <= steps; step += 1) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * step) / steps,
          y: from.y + ((to.y - from.y) * step) / steps,
        },
      ],
    });
  }
  await session.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await session.detach();
}

async function openGrid(browser: Browser, touch = false) {
  const context = await openContext(browser, 1440, 900, touch);
  const page = await context.newPage();
  const orders = await standInContacts(page);
  await page.goto("/#/contacts");
  await expect(table(page)).toBeVisible();
  return { context, page, orders };
}

/** Fonction starts right after Nom: once dragged onto Responsable it sits after it. */
async function expectFonctionPastResponsable(page: Page) {
  await expect
    .poll(async () => {
      const order = await labels(page);
      return order.indexOf("Fonction") > order.indexOf("Responsable");
    })
    .toBe(true);
}

test("a header dragged with the mouse moves its column, kept after a reload", async ({
  browser,
}) => {
  const { context, page } = await openGrid(browser);
  const from = await center(header(page, "Fonction"));
  const target = await center(header(page, "Responsable"));

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(target.x + 20, from.y, { steps: 20 });
  await page.mouse.up();

  await expectFonctionPastResponsable(page);
  const moved = await labels(page);
  await page.reload();
  await expect(table(page)).toBeVisible();
  expect(await labels(page)).toEqual(moved);
  await context.close();
});

test("a header dragged with a finger moves its column", async ({ browser }) => {
  const { context, page } = await openGrid(browser, true);
  const from = await center(header(page, "Fonction"));
  const target = await center(header(page, "Responsable"));

  await touchDrag(
    page,
    from,
    { x: target.x + 20, y: from.y },
    page.locator('[data-rfd-draggable-id="col-title"]'),
  );

  await expectFonctionPastResponsable(page);
  await context.close();
});

test("a header click sorts the list with an arrow, a second click reverses it", async ({
  browser,
}) => {
  const { context, page, orders } = await openGrid(browser);

  await header(page, "Fonction").click();
  await expect.poll(() => orders.at(-1)).toBe("title.asc");
  await expect(page.locator('th[aria-sort="ascending"]')).toContainText(
    "Fonction",
  );

  await header(page, "Fonction").click();
  await expect.poll(() => orders.at(-1)).toBe("title.desc");
  await expect(page.locator('th[aria-sort="descending"]')).toContainText(
    "Fonction",
  );
  await context.close();
});

test("a column resized by its right edge keeps its width after a reload", async ({
  browser,
}) => {
  const { context, page } = await openGrid(browser);
  const cell = page.locator("th", { has: header(page, "Fonction") });
  const edge = page.getByRole("separator", {
    name: "Redimensionner la colonne Fonction",
  });
  const before = (await cell.boundingBox())!.width;
  const start = await center(edge);

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y, { steps: 8 });
  await page.mouse.up();

  await expect
    .poll(async () => (await cell.boundingBox())!.width)
    .toBeGreaterThan(before + 70);
  await page.reload();
  await expect(table(page)).toBeVisible();
  await expect
    .poll(async () => (await cell.boundingBox())!.width)
    .toBeGreaterThan(before + 70);
  await context.close();
});

for (const [width, height] of [
  [430, 932],
  [390, 844],
  [360, 780],
] as const) {
  test(`the chooser moves a column by a finger drag at ${width} px`, async ({
    browser,
  }) => {
    const context = await openContext(browser, width, height, true);
    const page = await context.newPage();
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await standInContacts(page);
    await page.goto("/#/contacts");
    await expect(
      page.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    const noSideScroll = () =>
      expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        )
        .toBeLessThanOrEqual(0);
    await noSideScroll();

    const items = () =>
      page
        .getByRole("list", { name: "Colonnes du tableau" })
        .getByRole("listitem");
    const grip = (column: string) =>
      page.getByRole("button", { name: `Déplacer la colonne ${column}` });

    await page.getByRole("button", { name: "Champs" }).click();
    const owner = await settledBox(grip("Responsable"));
    const organization = await settledBox(grip("Organisation"));
    expect(owner.height).toBeGreaterThanOrEqual(44);
    expect(organization.height).toBeGreaterThanOrEqual(44);

    await touchDrag(
      page,
      { x: owner.x + owner.width / 2, y: owner.y + owner.height / 2 },
      { x: owner.x + owner.width / 2, y: organization.y + 4 },
      page.locator('[data-rfd-draggable-id="choose-owner"]'),
    );
    await expect(items().nth(3)).toHaveText("Responsable");
    await expect(items().nth(4)).toHaveText("Organisation");

    await page.getByRole("button", { name: "Fermer" }).click();
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Champs" }).click();
    await expect(items().nth(3)).toHaveText("Responsable");
    await noSideScroll();
    expect(failures).toEqual([]);
    await context.close();
  });
}

test("the chooser popover moves a column by a mouse drag, the lifted row staying under the pointer", async ({
  browser,
}) => {
  const { context, page } = await openGrid(browser);
  const items = () =>
    page
      .getByRole("list", { name: "Colonnes du tableau" })
      .getByRole("listitem");
  const grip = (column: string) =>
    page.getByRole("button", { name: `Déplacer la colonne ${column}` });

  await page.getByRole("button", { name: "Colonnes" }).click();
  const owner = await settledBox(grip("Responsable"));
  const organization = await settledBox(grip("Organisation"));
  const start = {
    x: owner.x + owner.width / 2,
    y: owner.y + owner.height / 2,
  };
  const end = { x: start.x, y: organization.y + 34 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const lifted = page.locator('[data-rfd-draggable-id="choose-owner"]');
  await page.mouse.move(start.x, start.y + 6);
  await expect(lifted).toHaveCSS("position", "fixed");
  const steps = 10;
  for (let step = 1; step <= steps; step += 1) {
    const y = start.y + ((end.y - start.y) * step) / steps;
    await page.mouse.move(start.x, y);
    await expect
      .poll(async () => {
        const box = (await lifted.boundingBox())!;
        return y >= box.y && y <= box.y + box.height;
      })
      .toBe(true);
  }
  await page.mouse.up();

  await expect(items().nth(3)).toHaveText("Responsable");
  await expect(items().nth(4)).toHaveText("Organisation");
  await page.reload();
  await expect(table(page)).toBeVisible();
  await page.getByRole("button", { name: "Colonnes" }).click();
  await expect(items().nth(3)).toHaveText("Responsable");
  await context.close();
});
