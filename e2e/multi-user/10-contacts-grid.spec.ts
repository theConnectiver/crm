import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import { baseUrl, freshAddress, sessionCookies } from "./support.ts";

// The editable contact grid (UX-ContactsGrid), through the page. The Stalwart
// fixture of this stack has no shared address book, so the contact rows come
// from an in-memory stand-in for /api/contacts_summary and /api/contacts/:id
// (the real write is proven in providers/http/contactGrid.node.test.ts). The
// saved views go to the real /api/meta/views routes and the column choice to
// the browser store, so those two are proven end to end.

test.describe.configure({ mode: "serial" });

const viewName = `Grid ${Date.now()}`;
const rows = [
  {
    id: 9001,
    first_name: "Ada",
    last_name: "Lovelace",
    title: "CTO",
    last_seen: "2026-11-01T10:00:00.000Z",
    status: "warm",
    tags: [],
    nb_tasks: 0,
  },
  {
    id: 9002,
    first_name: "Grace",
    last_name: "Hopper",
    title: "Amirale",
    last_seen: "2026-11-02T10:00:00.000Z",
    status: "hot",
    tags: [],
    nb_tasks: 0,
  },
];

async function openGrid(browser: Browser, width: number, height: number) {
  const [name, ...value] = sessionCookies().a.split("=");
  const context = await browser.newContext({
    viewport: { width, height },
    locale: "fr-FR",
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

/** In-memory contacts: the list answers from `rows`, a PATCH rewrites one row. */
async function standInContacts(page: Page) {
  await page.route("**/api/contacts_summary*", (route) =>
    route.fulfill({
      json: rows,
      headers: { "content-range": `items 0-1/${rows.length}` },
    }),
  );
  await page.route("**/api/contacts/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const id = Number(new URL(route.request().url()).pathname.split("/").pop());
    const row = rows.find((candidate) => candidate.id === id);
    Object.assign(row ?? {}, route.request().postDataJSON());
    return route.fulfill({ json: row });
  });
}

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

let context: BrowserContext;
let page: Page;
let problems: ReturnType<typeof watchLoad>;

test.beforeAll(async ({ browser }) => {
  context = await openGrid(browser, 1440, 900);
  page = await context.newPage();
  problems = watchLoad(page);
  await standInContacts(page);
  await page.goto("/#/contacts");
  await expect(
    page.getByRole("table", { name: "Liste des contacts" }),
  ).toBeVisible();
});

test.afterAll(async () => {
  await context.close();
});

const headers = () => page.locator("thead th").allTextContents();

test("a cell edited in place is still there after a reload", async () => {
  await page.getByRole("button", { name: "Modifier Fonction : CTO" }).click();
  const input = page.getByRole("textbox", { name: "Fonction" });
  await input.fill("Directrice technique");
  await input.press("Enter");
  await expect(
    page.getByRole("button", {
      name: "Modifier Fonction : Directrice technique",
    }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.getByRole("button", {
      name: "Modifier Fonction : Directrice technique",
    }),
  ).toBeVisible();
});

test("a column choice is kept after a reload", async () => {
  await page.getByRole("button", { name: "Colonnes" }).click();
  await page.getByRole("checkbox", { name: "Fonction" }).click();
  await expect.poll(headers).not.toContain("Fonction");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(
    page.getByRole("table", { name: "Liste des contacts" }),
  ).toBeVisible();
  expect(await headers()).not.toContain("Fonction");
});

test("a saved view is listed after a reload and recalls its columns", async () => {
  await page.getByRole("button", { name: "Vues" }).click();
  await page.getByLabel("Nom de la vue").fill(viewName);
  await page.getByRole("button", { name: "Enregistrer la vue" }).click();
  await expect(
    page.getByRole("button", { name: viewName, exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // Show the column again, then reload: the view must come back from the server.
  await page.getByRole("button", { name: "Colonnes" }).click();
  await page.getByRole("checkbox", { name: "Fonction" }).click();
  await expect.poll(headers).toContain("Fonction");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(
    page.getByRole("table", { name: "Liste des contacts" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Vues" }).click();
  await page.getByRole("button", { name: viewName, exact: true }).click();
  await expect.poll(headers).not.toContain("Fonction");

  await page
    .getByRole("button", { name: `Supprimer la vue ${viewName}` })
    .click();
  await expect(
    page.getByRole("button", { name: viewName, exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("the grid loads cleanly at 1440 px", async () => {
  expect(problems).toEqual({
    consoleErrors: [],
    pageErrors: [],
    cspViolations: [],
    badResponses: [],
  });
});

// The same features on a phone (UX-ContactsGrid-Mobile): the card list with
// saved views, displayed fields and quick edit, at 390 and 360 px.
for (const [width, height] of [
  [390, 844],
  [360, 780],
] as const) {
  test(`the contact cards offer views, fields and quick edit at ${width} px`, async ({
    browser,
  }) => {
    const phone = await openGrid(browser, width, height);
    const view = await phone.newPage();
    const phoneProblems = watchLoad(view);
    await standInContacts(view);
    await view.goto("/#/contacts");
    await expect(
      view.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    const noSideScroll = async () =>
      expect
        .poll(() =>
          view.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          ),
        )
        .toBeLessThanOrEqual(0);
    const bigEnough = async (name: string | RegExp) => {
      const box = await view
        .getByRole("button", { name })
        .first()
        .boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    };
    await noSideScroll();

    // Quick edit of a job title, in place on the card.
    const row = `Modifier Fonction : ${rows[1].title}`;
    await bigEnough(row);
    await view.getByRole("button", { name: row }).click();
    const input = view.getByRole("textbox", { name: "Fonction" });
    await input.fill(`Capitaine ${width}`);
    await input.press("Enter");
    const edited = view.getByRole("button", {
      name: `Modifier Fonction : Capitaine ${width}`,
    });
    await expect(edited).toBeVisible();
    await noSideScroll();

    // Saved view: create it, leave the fields, reload, recall it, delete it.
    const name = `Phone ${width} ${Date.now()}`;
    await bigEnough("Vues");
    await view.getByRole("button", { name: "Vues" }).click();
    await view.getByLabel("Nom de la vue").fill(name);
    await noSideScroll();
    await view.getByRole("button", { name: "Enregistrer la vue" }).click();
    await expect(view.getByRole("button", { name, exact: true })).toBeVisible();
    await view.getByRole("button", { name: "Fermer" }).click();

    // Displayed fields: hide the job title, it stays hidden after a reload.
    await bigEnough("Champs");
    await view.getByRole("button", { name: "Champs" }).click();
    await view.getByRole("checkbox", { name: "Fonction" }).click();
    await view.getByRole("button", { name: "Fermer" }).click();
    await expect(edited).toHaveCount(0);
    await view.reload();
    await expect(
      view.getByRole("heading", { name: "Contacts", level: 1 }),
    ).toBeVisible();
    await expect(view.getByText("Grace Hopper")).toBeVisible();
    await expect(edited).toHaveCount(0);

    // Recall the view saved with the job title shown: the field comes back.
    await view.getByRole("button", { name: "Vues" }).click();
    await view.getByRole("button", { name, exact: true }).click();
    await expect(edited).toBeVisible();
    await view.getByRole("button", { name: "Vues" }).click();
    await view
      .getByRole("button", { name: `Supprimer la vue ${name}` })
      .click();
    await expect(view.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
    await view.getByRole("button", { name: "Fermer" }).click();

    await view.waitForLoadState("networkidle");
    await noSideScroll();
    expect(phoneProblems).toEqual({
      consoleErrors: [],
      pageErrors: [],
      cspViolations: [],
      badResponses: [],
    });
    await phone.close();
  });
}
