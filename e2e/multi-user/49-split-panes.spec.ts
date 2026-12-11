import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// UI-P3: list and record side by side in resizable panes (companies, deals),
// and the collapsible, resizable sidebar. Widths and the rail state survive a
// reload; below 768 px nothing changes.

test.describe.configure({ mode: "serial" });

const people = actors();
let context: BrowserContext;
let page: Page;
let companyName = "";
let companyId = 0;
let dealName = "";
let contactLast = "";

const open = async (width: number, height = 900) => {
  await page.setViewportSize({ width, height });
};

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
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
  companyName = unique("Panneau");
  const company = await people.root.post("/api/companies", {
    name: companyName,
  });
  expect(company.status).toBe(201);
  companyId = company.json<{ id: number }>().id;
  contactLast = unique("Volet");
  const contact = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: contactLast,
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  dealName = unique("Affaire panneau");
  const deal = await people.root.post("/api/deals", {
    name: dealName,
    company_id: companyId,
    stage: "opportunity",
    amount: 1000,
    index: 0,
  });
  expect(deal.status).toBe(201);
});

test.afterAll(async () => {
  await context.close();
});

const box = async (locator: ReturnType<Page["locator"]>) => {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
};

const SHOTS = "docs/design/ui-p3";

// A screenshot is taken only once the record is on screen, never the skeleton.
const settled = async (detail: ReturnType<Page["locator"]>, text: RegExp) => {
  await expect(detail.getByText(text).first()).toBeVisible();
  await expect(detail.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForLoadState("networkidle");
};

test("companies: list and record sit side by side at 1440 px", async () => {
  await open(1440);
  await page.goto("/#/companies");
  await page.getByRole("link", { name: companyName }).click();
  const detail = page.locator('[data-slot="split-detail"]');
  await expect(
    detail.getByRole("heading", { name: companyName, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: companyName }).first(),
  ).toBeVisible();
  const list = await box(page.locator('[data-slot="split-list"]'));
  const pane = await box(detail);
  expect(list.x + list.width).toBeLessThanOrEqual(pane.x);
  await settled(detail, new RegExp(companyName));
  await page.screenshot({ path: `${SHOTS}/companies-1440.png` });
  await open(2000);
  const wide = await box(page.locator('[data-slot="resizable-split"]'));
  expect(wide.width).toBeGreaterThan(1500);
  await settled(detail, new RegExp(companyName));
  await page.screenshot({ path: `${SHOTS}/companies-2000.png` });
});

test("a width saved at 2000 px, reopened at 1024 px, keeps the list and the record usable", async () => {
  await open(2000);
  await page.goto("/#/companies");
  await page.evaluate(() =>
    window.localStorage.setItem("cosmo.split.companies", "1000"),
  );
  await page.reload();
  await page.getByRole("link", { name: companyName }).first().click();
  await open(1024, 800);
  const detail = page.locator('[data-slot="split-detail"]');
  await expect(
    detail.getByRole("heading", { name: companyName, level: 1 }),
  ).toBeVisible();
  const list = await box(page.locator('[data-slot="split-list"]'));
  const pane = await box(detail);
  expect(list.width).toBeGreaterThanOrEqual(360);
  expect(pane.width).toBeGreaterThanOrEqual(360);
  expect(pane.x + pane.width).toBeLessThanOrEqual(1024);
  await page.evaluate(() =>
    window.localStorage.removeItem("cosmo.split.companies"),
  );
  await open(1440);
  await page.reload();
  await expect(detail).toBeVisible();
});

test("companies: the pane width persists after a reload, a double click resets it", async () => {
  await open(1440);
  const detail = page.locator('[data-slot="split-detail"]');
  const handle = page.getByRole("separator", {
    name: "Redimensionner le volet",
  });
  const before = (await box(detail)).width;
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await box(detail)).width).toBe(before + 48);

  await page.reload();
  await expect(detail).toBeVisible();
  expect((await box(detail)).width).toBe(before + 48);

  await handle.dblclick();
  await expect.poll(async () => (await box(detail)).width).toBe(before);
});

test("companies: a corrupt stored width falls back to the default", async () => {
  await page.evaluate(() =>
    window.localStorage.setItem("cosmo.split.companies", "not-a-number"),
  );
  await page.reload();
  const detail = page.locator('[data-slot="split-detail"]');
  await expect(detail).toBeVisible();
  expect((await box(detail)).width).toBe(520);
});

test("contacts: the grid and the contact hub sit side by side at 1440 px", async () => {
  await open(1440);
  await page.goto("/#/contacts");
  await page.getByRole("link", { name: new RegExp(contactLast) }).click();
  const detail = page.locator('[data-slot="split-detail"]');
  await expect(detail).toBeVisible();
  await expect(page).toHaveURL(/preview=\d+/);
  const list = await box(page.locator('[data-slot="split-list"]'));
  const pane = await box(detail);
  expect(list.x + list.width).toBeLessThanOrEqual(pane.x);
  await settled(detail, new RegExp(contactLast));
  await page.screenshot({ path: `${SHOTS}/contacts-1440.png` });
  await open(2000);
  await settled(detail, new RegExp(contactLast));
  await page.screenshot({ path: `${SHOTS}/contacts-2000.png` });
});

test("deals: the board stays and a card opens the side preview", async () => {
  await open(1440);
  await page.goto("/#/deals");
  await page.getByText(dealName, { exact: true }).click();
  const detail = page.locator('[data-slot="split-detail"]');
  await expect(detail.getByRole("heading", { name: dealName })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Opportunité" })).toBeVisible();
  await settled(detail, new RegExp(dealName));
  await page.screenshot({ path: `${SHOTS}/deals-1440.png` });
  await open(2000);
  await settled(detail, new RegExp(dealName));
  await page.screenshot({ path: `${SHOTS}/deals-2000.png` });
  await page.getByRole("button", { name: "Fermer l'aperçu" }).click();
  await expect(detail).toHaveCount(0);
});

test("deals: below 1024 px a card opens the record in a dialog, not a side pane", async () => {
  await open(900);
  await page.goto("/#/deals");
  await page.getByText(dealName, { exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: dealName })).toBeVisible();
  await expect(page.locator('[data-slot="split-detail"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="resizable-split"]')).toHaveCount(0);
  await open(390, 844);
  await expect(dialog.getByRole("heading", { name: dealName })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${SHOTS}/deals-390.png` });
});

test("contacts: at 390 px a contact opens as its own page", async () => {
  await open(390, 844);
  await page.goto("/#/contacts");
  await page
    .getByRole("link", { name: new RegExp(contactLast) })
    .first()
    .click();
  await expect(page).toHaveURL(/contacts\/\d+\/show/);
  await expect(page.getByText(new RegExp(contactLast)).first()).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${SHOTS}/contacts-390.png` });
});

test("the sidebar collapses to a rail with tooltips, and stays that way after a reload", async () => {
  await open(1440);
  await page.goto("/#/companies");
  const sidebar = page.locator('[data-slot="sidebar"]');
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
  expect((await box(sidebar)).width).toBe(232);

  await page.getByRole("button", { name: "Réduire le menu" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  expect((await box(sidebar)).width).toBe(64);
  await page.getByRole("link", { name: "Entreprises" }).hover();
  await expect(
    page.locator("[data-slot=tooltip-content]", { hasText: "Entreprises" }),
  ).toBeVisible();

  await page.reload();
  await expect(sidebar).toHaveAttribute("data-collapsed", "true");
  await page.getByRole("button", { name: "Développer le menu" }).click();
  await expect(sidebar).toHaveAttribute("data-collapsed", "false");
});

test("the sidebar width is kept and a double click on its handle resets it", async () => {
  const sidebar = page.locator('[data-slot="sidebar"]');
  const handle = page.getByRole("separator", {
    name: "Redimensionner le menu",
  });
  await handle.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await box(sidebar)).width).toBe(248);
  await page.reload();
  expect((await box(sidebar)).width).toBe(248);
  await handle.dblclick();
  await expect.poll(async () => (await box(sidebar)).width).toBe(232);
});

test("at 390 px the screens keep their page-by-page navigation", async () => {
  await open(390, 844);
  await page.goto("/#/companies");
  await expect(page.locator('[data-slot="sidebar"]')).toBeHidden();
  await expect(page.locator('[data-slot="resizable-split"]')).toHaveCount(0);
  await page.getByRole("link", { name: companyName }).first().click();
  await expect(page).toHaveURL(new RegExp(`companies/${companyId}/show`));
  await expect(page.getByRole("heading", { name: companyName })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${SHOTS}/companies-390.png` });
});
