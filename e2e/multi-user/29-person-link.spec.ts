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

// HUB-23: the sender of a mail row, the sender of the reader and the contact
// results of the global search open the contact hub with ?from=, the back icon
// returns to the origin, and tapping the body of a row still opens the message.

test.describe.configure({ mode: "serial" });

const root = actors().root;
const lastName = unique("Martin person-link");
const email =
  `${unique("zoe person-link").replace(/\s+/g, "-")}@example.test`.toLowerCase();
let contactId = 0;

const viewports = [
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
];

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

/** Give every fixture message the sender of the contact; keep everything else real. */
async function withSender(page: Page) {
  const from = [{ name: `Zoé ${lastName}`, email }];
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
    await route.fulfill({ response: real, json: { ...body, from } });
  });
  await page.route(
    /\/api\/mail\/accounts\/[^/]+\/messages\?/,
    async (route) => {
      const real = await route.fetch();
      const body = (await real.json()) as { items: Record<string, unknown>[] };
      await route.fulfill({
        response: real,
        json: { ...body, items: body.items.map((item) => ({ ...item, from })) },
      });
    },
  );
}

test.beforeAll(async () => {
  const contact = await root.post("/api/contacts", {
    first_name: "Zoé",
    last_name: lastName,
    email_jsonb: [{ email, type: "Work" }],
  });
  expect(contact.status).toBe(201);
  contactId = contact.json<{ id: number }>().id;
});

test.afterAll(async () => {
  if (contactId) await root.delete(`/api/contacts/${contactId}`);
});

const hubUrl = (from: string) =>
  new RegExp(`#/contacts/${contactId}/show\\?from=${from}$`);

for (const viewport of viewports) {
  const phone = viewport.width < 760;
  const at = `at ${viewport.width} px`;

  test(`a mail row opens the hub of its sender, the back icon returns, the subject still opens the message ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await withSender(page);
    await page.goto("/#/mail");

    if (phone) {
      const avatar = page
        .getByRole("link", {
          name: `Ouvrir la fiche de Zoé ${lastName}`,
          exact: true,
        })
        .first();
      await expect(avatar).toBeVisible();
      const box = (await avatar.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await avatar.click();
    } else {
      const name = page
        .getByRole("link", { name: `Zoé ${lastName}`, exact: true })
        .first();
      await expect(name).toBeVisible();
      await name.click();
    }
    await expect(page).toHaveURL(hubUrl("%2Fmail"));
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(lastName) }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.getByRole("button", { name: /^Retour/ }).click();
    await expect(page).toHaveURL(/#\/mail$/);

    await page.getByRole("button", { name: "Private to root" }).click();
    await expect(page).toHaveURL(/#\/mail\?message=/);
    // The sender routes wait for their real fetch before the context goes.
    await page.unrouteAll({ behavior: "wait" });
    await ctx.close();
  });

  test(`the reader icon opens the hub of the sender ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await withSender(page);
    await page.goto("/#/mail");
    await page.getByRole("button", { name: "Private to root" }).click();

    const icon = page
      .getByRole("article")
      .first()
      .getByRole("link", { name: `Ouvrir la fiche de Zoé ${lastName}` });
    await expect(icon).toBeVisible();
    if (phone) {
      const box = (await icon.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await icon.click();

    await expect(page).toHaveURL(hubUrl("%2Fmail%3Fmessage%3D[^&]+"));
    // The sender routes wait for their real fetch before the context goes.
    await page.unrouteAll({ behavior: "wait" });
    await ctx.close();
  });

  test(`a contact result of the global search opens the hub ${at}`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, viewport);
    const page = await ctx.newPage();
    await page.goto("/#/mail");

    await page.getByRole("button", { name: "Rechercher", exact: true }).click();
    await page.getByRole("combobox", { name: "Rechercher" }).fill(lastName);
    const result = page.getByRole("option").filter({ hasText: lastName });
    await expect(result.first()).toBeVisible();
    await result.first().click();

    await expect(page).toHaveURL(hubUrl("%2Fmail"));
    await ctx.close();
  });
}
