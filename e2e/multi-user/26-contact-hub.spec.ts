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

// The contact hub (HUB-15): at 1440 px the thread and a 320 px side zone behind
// a 1 px edge; at 360, 390 and 430 px a strip of tabs under a header whose
// icons keep 44 px targets. The header, the strip and the bottom tab bar never
// overlap and nothing scrolls sideways. The slots still show what the old
// contact page showed (interim content).

test.describe.configure({ mode: "serial" });

const people = actors();
const lastName = unique("Lovelace contact-hub");
const companyName = unique("Acme contact-hub");
let contactId = 0;

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().a.split("=");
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

const boxes = (page: Page) =>
  page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el) return null;
      const { top, bottom, left, right } = el.getBoundingClientRect();
      return { top, bottom, left, right };
    };
    return {
      header: rect(document.querySelector('[data-slot="hub-header"]')),
      strip: rect(document.querySelector('[role="tablist"]')),
      bar: rect(document.querySelector("nav:has([data-tab-id=more])")),
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });

test.beforeAll(async () => {
  const company = await people.a.post("/api/companies", { name: companyName });
  expect(company.status).toBe(201);
  const ada = await people.a.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    company_id: company.json<{ id: number }>().id,
    email_jsonb: [],
    phone_jsonb: [{ number: "01 23 45 67 89", type: "Work" }],
  });
  expect(ada.status).toBe(201);
  contactId = ada.json<{ id: number }>().id;
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the header, the tab strip and the tab bar are disjoint`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await page.goto(`/#/contacts/${contactId}/show?from=%2Ftasks`);

    await expect(
      page.getByRole("heading", { name: `Ada ${lastName}`, level: 1 }),
    ).toBeVisible();
    for (const tab of ["Fil", "Affaires", "Tâches", "Fichiers", "Infos"]) {
      await expect(page.getByRole("tab", { name: tab })).toBeVisible();
    }

    const { header, strip, bar, scrollWidth, clientWidth } = await boxes(page);
    expect(header!.bottom).toBeLessThanOrEqual(strip!.top);
    expect(strip!.bottom).toBeLessThanOrEqual(bar!.top);
    expect(scrollWidth).toBe(clientWidth);

    // Every icon and link of the header is a 44 px target.
    const small = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="hub-header"] button, [data-slot="hub-header"] a',
        ),
      ]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => Math.round(r.width) < 44 || Math.round(r.height) < 44),
    );
    expect(small).toEqual([]);

    await page.getByRole("tab", { name: "Affaires" }).click();
    await expect(
      page.getByText("Aucune affaire pour ce contact."),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Fichiers" }).click();
    await expect(
      page.getByText("Aucun fichier pour ce contact."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Appeler" })).toHaveAttribute(
      "href",
      "tel:0123456789",
    );
    await ctx.close();
  });
}

test("the back icon returns to the address in ?from=", async ({ browser }) => {
  const ctx = await sessionContext(browser, { width: 390, height: 780 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show?from=%2Ftasks`);
  await page.getByRole("tab", { name: "Tâches" }).click();
  await page.getByRole("button", { name: /^Retour/ }).click();
  await expect(page).toHaveURL(/#\/tasks$/);
  await ctx.close();
});

test("deleting shows a named toast with Annuler, no dialog, and Annuler keeps the contact", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 390, height: 780 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  await page.getByRole("button", { name: "Plus d'actions" }).click();
  await page.getByRole("menuitem", { name: "Supprimer" }).click();

  await expect(page.getByText(`Ada ${lastName} supprimé`)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(
    page.getByRole("heading", { name: `Ada ${lastName}`, level: 1 }),
  ).toBeVisible();
  expect((await people.a.get(`/api/contacts/${contactId}`)).status).toBe(200);
  await ctx.close();
});

test("at 1440 px the thread sits beside a 320 px side zone behind a 1 px edge", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  await expect(
    page.getByRole("heading", { name: `Ada ${lastName}`, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  const layout = await page.evaluate(() => {
    const side = document.querySelector("main aside") as HTMLElement;
    const header = document.querySelector(
      '[data-slot="hub-header"]',
    ) as HTMLElement;
    return {
      side: side.getBoundingClientRect().width,
      edge: getComputedStyle(side).borderLeftWidth,
      headerRow: header.firstElementChild!.getBoundingClientRect().height,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    };
  });
  // The first child of the hub header is the shared PageHeader (0e85499): crumb
  // row plus title row.
  expect(layout).toMatchObject({ side: 320, edge: "1px", headerRow: 107 });
  expect(layout.scrollWidth).toBe(layout.clientWidth);
  await ctx.close();
});
