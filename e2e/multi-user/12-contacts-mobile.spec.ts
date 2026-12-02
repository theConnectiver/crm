import { DatabaseSync } from "node:sqlite";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies, unique } from "./support.ts";

// The contact screens at phone width (L22-contacts): the create form saves
// (the server refused the newsletter switch's boolean with a 400), the list has
// its name search, and the record keeps the desktop actions. Page width is
// 390 and 360 px; nothing scrolls sideways. The Stalwart fixture has no address
// book, so contacts are seeded straight into the database file when the stack
// exposes it (E2E_DATABASE_PATH); without it the data-dependent tests skip.

test.describe.configure({ mode: "serial" });

const databasePath = process.env.E2E_DATABASE_PATH;
const lastName = unique("Lovelace");
const otherLastName = unique("Hopper");
const companyName = unique("Acme");
let contactId = 0;

function seed() {
  const db = new DatabaseSync(databasePath!);
  try {
    const companyId = Number(
      db.prepare("insert into companies (name) values (?)").run(companyName)
        .lastInsertRowid,
    );
    const insert = db.prepare(
      "insert into contact_refs (stalwart_id, first_name, last_name, company_id) values (?, ?, ?, ?)",
    );
    contactId = Number(
      insert.run(unique("seed"), "Ada", lastName, companyId).lastInsertRowid,
    );
    insert.run(unique("seed"), "Grace", otherLastName, null);
  } finally {
    db.close();
  }
}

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

/** Listens for the four kinds of load problem (UA 4). */
function watchLoad(target: Page) {
  const problems = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    cspViolations: [] as string[],
    badResponses: [] as string[],
  };
  target.on("console", (message) => {
    if (message.type() === "error") problems.consoleErrors.push(message.text());
  });
  target.on("pageerror", (error) => problems.pageErrors.push(error.message));
  target.on("response", (response: Response) => {
    if (response.status() >= 400)
      problems.badResponses.push(`${response.status()} ${response.url()}`);
  });
  void target.exposeFunction("__reportCsp", (blocked: string) =>
    problems.cspViolations.push(blocked),
  );
  void target.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as Record<string, (b: string) => void>).__reportCsp(
        event.blockedURI,
      );
    });
  });
  return problems;
}

const clean = {
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  badResponses: [],
};

const hscroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** The height of the element behind a role and name, in px. */
const heightOf = async (page: Page, role: "button" | "link", name: string) =>
  Math.round((await page.getByRole(role, { name }).boundingBox())!.height);

test.beforeAll(() => {
  if (databasePath) seed();
});

for (const width of [1440, 390, 360]) {
  test(`the create form has a title and saves a contact at ${width} px`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    const problems = watchLoad(page);

    await page.goto("/#/contacts/create");
    await expect(
      page.getByRole("heading", { name: "Nouveau contact", level: 1 }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(problems).toEqual(clean);
    expect(await hscroll(page)).toBeLessThanOrEqual(0);

    await page.getByRole("textbox", { name: "Prénom" }).fill("Zoé");
    await page
      .getByRole("textbox", { name: "Nom", exact: true })
      .fill(unique("Testeur"));
    const answered = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/contacts") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Enregistrer" }).click();
    const response = await answered;

    // The newsletter switch sends a boolean the server used to refuse with
    // "has_newsletter: expected number, received boolean".
    expect(await response.text()).not.toContain("has_newsletter");
    expect(response.status()).not.toBe(400);
    await ctx.close();
  });
}

for (const width of [390, 360]) {
  test.describe(`on a phone, ${width} px`, () => {
    test.skip(!databasePath, "needs E2E_DATABASE_PATH to seed contacts");
    const viewport = { width, height: 780 };

    test("the list has a name search of at least 44 px that narrows the list", async ({
      browser,
    }) => {
      const ctx = await sessionContext(browser, viewport);
      const page = await ctx.newPage();
      const problems = watchLoad(page);
      await page.goto("/#/contacts");

      const search = page.getByRole("searchbox", {
        name: "Rechercher un contact",
      });
      await expect(search).toBeVisible();
      expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByText(otherLastName)).toBeVisible();

      await search.fill(lastName);
      await expect(page.getByText(otherLastName)).toHaveCount(0);
      await expect(page.getByText(lastName)).toBeVisible();

      await page.waitForLoadState("networkidle");
      expect(problems).toEqual(clean);
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      await ctx.close();
    });

    test("the record keeps its desktop actions and 44 px targets", async ({
      browser,
    }) => {
      const ctx = await sessionContext(browser, viewport);
      const page = await ctx.newPage();
      const problems = watchLoad(page);
      await page.goto(`/#/contacts/${contactId}/show`);

      // The title is the name, not "Contact <name>"; the edit button is named
      // like the desktop link.
      await expect(
        page.getByRole("heading", { name: `Ada ${lastName}`, level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Modifier le contact" }),
      ).toBeVisible();
      await expect(page.getByRole("link", { name: companyName })).toBeVisible();
      expect(await heightOf(page, "link", companyName)).toBeGreaterThanOrEqual(
        44,
      );

      await page.getByRole("tab", { name: "Détails" }).click();
      for (const name of [
        "Exporter en vCard",
        "Fusionner avec un autre contact",
        "Supprimer",
      ]) {
        await expect(page.getByRole("button", { name })).toBeVisible();
        expect(await heightOf(page, "button", name)).toBeGreaterThanOrEqual(44);
      }

      await page.waitForLoadState("networkidle");
      expect(problems).toEqual(clean);
      expect(await hscroll(page)).toBeLessThanOrEqual(0);
      await ctx.close();
    });
  });
}
